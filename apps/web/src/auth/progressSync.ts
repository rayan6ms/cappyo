import { createSignal } from "solid-js";
import {
  createCappyoApiClient,
  fetchProgressSnapshot,
  importGuestProgressToServer,
  syncProgressToServer,
  type CompletionOperation,
  type ResumePosition,
} from "../api/client";
import { setVerifiedXpBonus } from "../lib/learnerStats";
import {
  clearAccountLocalData,
  enqueueAccountSave,
  loadAccountMeta,
  loadAccountSaveQueue,
  loadAllAccountProgress,
  removeAccountSaveQueueItems,
  saveAccountProgressSnapshot,
  saveLocalAccountLessonProgress,
  type AccountLessonProgressRecord,
} from "../storage/accountStore";
import { loadAllLessonProgress } from "../storage/guestStore";

export interface AccountSyncState {
  accountId: string | undefined;
  status: "idle" | "syncing" | "synced" | "pending" | "paused_quota" | "deleting";
  pendingCount: number;
  resumeConflict: boolean;
  resume: ResumePosition | undefined;
  verifiedXpTotal: number;
  lessons: Record<string, AccountLessonProgressRecord>;
  message: string | undefined;
}

const DEFAULT_SYNC_STATE: AccountSyncState = {
  accountId: undefined,
  status: "idle",
  pendingCount: 0,
  resumeConflict: false,
  resume: undefined,
  verifiedXpTotal: 0,
  lessons: {},
  message: undefined,
};

let sessionGeneration = 0;
let activeAccountId: string | undefined;

const [syncState, setSyncStateRaw] = createSignal<AccountSyncState>(DEFAULT_SYNC_STATE);

function setSyncState(
  next: AccountSyncState | ((prev: AccountSyncState) => AccountSyncState),
): AccountSyncState {
  const resolved = typeof next === "function" ? setSyncStateRaw(next) : setSyncStateRaw(next);
  setVerifiedXpBonus(resolved.verifiedXpTotal);
  return resolved;
}

export function getAccountSyncState(): AccountSyncState {
  return syncState();
}

export function resetAccountSyncContext(nextAccountId: string | undefined): number {
  sessionGeneration += 1;
  activeAccountId = nextAccountId;
  setSyncState({
    ...DEFAULT_SYNC_STATE,
    accountId: nextAccountId,
  });
  return sessionGeneration;
}

function isCurrentAccountContext(accountId: string, generation: number): boolean {
  return activeAccountId === accountId && sessionGeneration === generation;
}

export async function hydrateAccountProgressAndReplay(
  accountId: string,
  bearerToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<boolean> {
  const generation =
    activeAccountId === accountId ? sessionGeneration : resetAccountSyncContext(accountId);

  const [localLessons, localMeta, queued] = await Promise.all([
    loadAllAccountProgress(accountId),
    loadAccountMeta(accountId),
    loadAccountSaveQueue(accountId),
  ]);
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  setSyncState({
    accountId,
    status: "syncing",
    pendingCount: queued.length,
    resumeConflict: false,
    resume: localMeta.resume,
    verifiedXpTotal: localMeta.verifiedXpTotal,
    lessons: localLessons,
    message: undefined,
  });

  if (queued.length > 0) {
    return replayAccountSaveQueue(accountId, bearerToken, fetchImpl);
  }

  const client = createCappyoApiClient({
    fetch: (request) => fetchImpl(request),
  });
  const outcome = await fetchProgressSnapshot(bearerToken, client);
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  if (!outcome.ok) {
    if (outcome.code === "account_deleting" || outcome.status === 410) {
      await clearAccountLocalData(accountId);
      if (isCurrentAccountContext(accountId, generation)) {
        setSyncState({
          ...DEFAULT_SYNC_STATE,
          status: "deleting",
          message: outcome.message,
        });
      }
      return false;
    }

    setSyncState((prev) => ({
      ...prev,
      status: outcome.status === 429 ? "paused_quota" : "pending",
      message: outcome.message,
    }));
    return false;
  }

  await saveAccountProgressSnapshot(accountId, outcome.data);
  const refreshedLessons = await loadAllAccountProgress(accountId);
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  setSyncState({
    accountId,
    status: "synced",
    pendingCount: 0,
    resumeConflict: false,
    resume: outcome.data.resume,
    verifiedXpTotal: outcome.data.verifiedXpTotal,
    lessons: refreshedLessons,
    message: undefined,
  });
  return true;
}

export async function replayAccountSaveQueue(
  accountId: string,
  bearerToken: string | undefined,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<boolean> {
  const generation = sessionGeneration;
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  const queued = await loadAccountSaveQueue(accountId);
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  if (queued.length === 0) {
    setSyncState((prev) => ({
      ...prev,
      pendingCount: 0,
      status: prev.status === "syncing" ? "synced" : prev.status,
    }));
    return true;
  }

  if (!bearerToken) {
    setSyncState((prev) => ({
      ...prev,
      status: "pending",
      pendingCount: queued.length,
      message: "Salvamento pendente na fila local desta conta até a sessão ser renovada.",
    }));
    return false;
  }

  setSyncState((prev) => ({
    ...prev,
    status: "syncing",
    pendingCount: queued.length,
    message: undefined,
  }));

  const batch = queued.slice(0, 50);
  const latestResumeUpdate = batch.toReversed().find((item) => item.resumeUpdate)?.resumeUpdate;

  const client = createCappyoApiClient({
    fetch: (request) => fetchImpl(request),
  });
  const outcome = await syncProgressToServer(
    bearerToken,
    {
      operations: batch.map((item) => item.operation),
      resumeUpdate: latestResumeUpdate ?? null,
    },
    client,
  );

  // Critical account-switch & sign-out invariant: ignore late responses from a previous account/generation
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  if (!outcome.ok) {
    if (outcome.code === "account_deleting" || outcome.status === 410) {
      await clearAccountLocalData(accountId);
      if (isCurrentAccountContext(accountId, generation)) {
        setSyncState({
          ...DEFAULT_SYNC_STATE,
          status: "deleting",
          message: outcome.message,
        });
      }
      return false;
    }

    setSyncState((prev) => ({
      ...prev,
      status: outcome.status === 429 ? "paused_quota" : "pending",
      pendingCount: queued.length,
      message:
        outcome.status === 429
          ? "Limite diário da API atingido. Retentativas pausadas; seu progresso local está salvo."
          : outcome.message,
    }));
    return false;
  }

  await removeAccountSaveQueueItems(
    accountId,
    batch.map((item) => item.opId),
  );
  await saveAccountProgressSnapshot(accountId, {
    lessons: outcome.data.lessons,
    resume: outcome.data.resume,
    verifiedXpTotal: outcome.data.verifiedXpTotal,
  });

  const [remainingQueue, updatedLessons] = await Promise.all([
    loadAccountSaveQueue(accountId),
    loadAllAccountProgress(accountId),
  ]);
  if (!isCurrentAccountContext(accountId, generation)) {
    return false;
  }

  setSyncState({
    accountId,
    status: remainingQueue.length === 0 ? "synced" : "pending",
    pendingCount: remainingQueue.length,
    resumeConflict: outcome.data.resumeConflict,
    resume: outcome.data.resume,
    verifiedXpTotal: outcome.data.verifiedXpTotal,
    lessons: updatedLessons,
    message: outcome.data.resumeConflict
      ? "Outro dispositivo avançou mais recentemente. Posição de retomada atualizada sem perder seus rascunhos locais."
      : undefined,
  });
  return remainingQueue.length === 0;
}

export async function recordSignedInCompletion(input: {
  accountId: string;
  bearerToken: string | undefined;
  operation: CompletionOperation;
  fetchImpl?: typeof globalThis.fetch;
}): Promise<AccountLessonProgressRecord> {
  const generation = sessionGeneration;
  const saved = await saveLocalAccountLessonProgress(input.accountId, input.operation);
  const meta = await loadAccountMeta(input.accountId);

  await enqueueAccountSave(input.accountId, {
    operation: input.operation,
    resumeUpdate: {
      courseId: input.operation.courseId,
      lessonId: input.operation.lessonId,
      exerciseIndex: input.operation.lastExerciseIndex,
      expectedRevision: meta.resume.revision,
    },
  });

  if (isCurrentAccountContext(input.accountId, generation)) {
    const [lessons, queued] = await Promise.all([
      loadAllAccountProgress(input.accountId),
      loadAccountSaveQueue(input.accountId),
    ]);
    if (isCurrentAccountContext(input.accountId, generation)) {
      setSyncState((prev) => ({
        ...prev,
        accountId: input.accountId,
        lessons,
        pendingCount: queued.length,
      }));
    }
    void replayAccountSaveQueue(input.accountId, input.bearerToken, input.fetchImpl);
  }

  return saved;
}

export async function importGuestProgressIntoAccount(
  accountId: string,
  bearerToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ ok: boolean; importedCount: number; verifiedXpAwarded: number; message: string }> {
  const generation = sessionGeneration;
  if (!isCurrentAccountContext(accountId, generation)) {
    return {
      ok: false,
      importedCount: 0,
      verifiedXpAwarded: 0,
      message: "Sessão alterada antes da importação.",
    };
  }

  const guestProgressMap = await loadAllLessonProgress();
  const guestLessons: CompletionOperation[] = Object.values(guestProgressMap)
    .filter((item) => item.completedExerciseIds.length > 0)
    .map((item) => ({
      courseId: item.courseId,
      lessonId: item.lessonId,
      lessonVersion: item.lessonVersion,
      completedExerciseIds: item.completedExerciseIds,
      lastExerciseIndex: item.lastExerciseIndex,
      totalExercises: item.completedAt
        ? item.completedExerciseIds.length
        : item.completedExerciseIds.length + 1,
    }));

  if (guestLessons.length === 0) {
    return {
      ok: true,
      importedCount: 0,
      verifiedXpAwarded: 0,
      message: "Nenhum progresso de visitante concluído encontrado neste navegador.",
    };
  }

  const client = createCappyoApiClient({
    fetch: (request) => fetchImpl(request),
  });
  const outcome = await importGuestProgressToServer(
    bearerToken,
    { lessons: guestLessons.slice(0, 50) },
    client,
  );
  if (!isCurrentAccountContext(accountId, generation)) {
    return {
      ok: false,
      importedCount: 0,
      verifiedXpAwarded: 0,
      message: "Sessão alterada durante a importação.",
    };
  }

  if (!outcome.ok) {
    return {
      ok: false,
      importedCount: 0,
      verifiedXpAwarded: 0,
      message: outcome.message,
    };
  }

  await saveAccountProgressSnapshot(accountId, {
    lessons: outcome.data.lessons,
    resume: outcome.data.resume,
    verifiedXpTotal: outcome.data.verifiedXpTotal,
  });
  const lessons = await loadAllAccountProgress(accountId);
  if (isCurrentAccountContext(accountId, generation)) {
    setSyncState((prev) => ({
      ...prev,
      status: "synced",
      lessons,
      resume: outcome.data.resume,
      verifiedXpTotal: outcome.data.verifiedXpTotal,
      message: `${String(outcome.data.importedCount)} lição(ões) importadas como progresso pessoal (0 XP verificado).`,
    }));
  }

  return {
    ok: true,
    importedCount: outcome.data.importedCount,
    verifiedXpAwarded: outcome.data.verifiedXpAwarded,
    message: `${String(outcome.data.importedCount)} lição(ões) importadas como progresso pessoal (0 XP verificado).`,
  };
}
