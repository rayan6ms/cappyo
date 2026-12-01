import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  CompletionOperation,
  LessonProgressItem,
  ProgressSnapshotResponse,
  ResumePosition,
  ResumePositionUpdate,
} from "../api/client";

interface AccountDraftRecord {
  key: string;
  accountId: string;
  courseId: string;
  lessonId: string;
  exerciseId: string;
  exerciseVersion: number;
  value: string;
  updatedAt: string;
}

export interface AccountLessonProgressRecord extends LessonProgressItem {
  key: string;
  accountId: string;
}

export interface QueuedAccountSaveRecord {
  key: string;
  opId: string;
  accountId: string;
  operation: CompletionOperation;
  resumeUpdate?: ResumePositionUpdate;
  queuedAt: string;
}

export interface AccountMetaRecord {
  accountId: string;
  resume: ResumePosition;
  verifiedXpTotal: number;
  updatedAt: string;
}

interface AccountDBSchema extends DBSchema {
  accountDrafts: {
    key: string;
    value: AccountDraftRecord;
  };
  accountProgress: {
    key: string;
    value: AccountLessonProgressRecord;
  };
  accountQueue: {
    key: string;
    value: QueuedAccountSaveRecord;
  };
  accountMeta: {
    key: string;
    value: AccountMetaRecord;
  };
}

const DB_NAME = "cappyo-accounts";
const DB_VERSION = 1;

const memoryDrafts = new Map<string, AccountDraftRecord>();
const memoryProgress = new Map<string, AccountLessonProgressRecord>();
const memoryQueue = new Map<string, QueuedAccountSaveRecord>();
const memoryMeta = new Map<string, AccountMetaRecord>();

let dbPromise: Promise<IDBPDatabase<AccountDBSchema> | null> | undefined;

function accountDraftKey(
  accountId: string,
  courseId: string,
  lessonId: string,
  exerciseId: string,
): string {
  return `${accountId}:${courseId}:${lessonId}:${exerciseId}`;
}

function accountProgressKey(accountId: string, courseId: string, lessonId: string): string {
  return `${accountId}:${courseId}:${lessonId}`;
}

function accountQueueKey(accountId: string, opId: string): string {
  return `${accountId}:${opId}`;
}

function getAccountDb(): Promise<IDBPDatabase<AccountDBSchema> | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  dbPromise ??= openDB<AccountDBSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("accountDrafts")) {
        db.createObjectStore("accountDrafts", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("accountProgress")) {
        db.createObjectStore("accountProgress", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("accountQueue")) {
        db.createObjectStore("accountQueue", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("accountMeta")) {
        db.createObjectStore("accountMeta", { keyPath: "accountId" });
      }
    },
  }).catch(() => null);
  return dbPromise;
}

export async function loadAccountDrafts(
  accountId: string,
  courseId: string,
  lessonId: string,
): Promise<Record<string, string>> {
  const prefix = `${accountId}:${courseId}:${lessonId}:`;
  const result: Record<string, string> = {};
  const db = await getAccountDb();
  const records = db ? await db.getAll("accountDrafts") : [...memoryDrafts.values()];
  for (const record of records) {
    if (record.accountId === accountId && record.key.startsWith(prefix)) {
      result[record.exerciseId] = record.value;
    }
  }
  return result;
}

export async function saveAccountDraft(
  accountId: string,
  input: {
    courseId: string;
    lessonId: string;
    exerciseId: string;
    exerciseVersion: number;
    value: string;
  },
): Promise<void> {
  const record: AccountDraftRecord = {
    key: accountDraftKey(accountId, input.courseId, input.lessonId, input.exerciseId),
    accountId,
    courseId: input.courseId,
    lessonId: input.lessonId,
    exerciseId: input.exerciseId,
    exerciseVersion: input.exerciseVersion,
    value: input.value,
    updatedAt: new Date().toISOString(),
  };
  const db = await getAccountDb();
  if (!db) {
    memoryDrafts.set(record.key, record);
    return;
  }
  await db.put("accountDrafts", record);
}

export async function loadAccountLessonProgress(
  accountId: string,
  courseId: string,
  lessonId: string,
): Promise<AccountLessonProgressRecord | undefined> {
  const key = accountProgressKey(accountId, courseId, lessonId);
  const db = await getAccountDb();
  if (!db) {
    return memoryProgress.get(key);
  }
  return db.get("accountProgress", key);
}

export async function loadAllAccountProgress(
  accountId: string,
): Promise<Record<string, AccountLessonProgressRecord>> {
  const map: Record<string, AccountLessonProgressRecord> = {};
  const db = await getAccountDb();
  const records = db ? await db.getAll("accountProgress") : [...memoryProgress.values()];
  for (const record of records) {
    if (record.accountId === accountId) {
      map[`${record.courseId}:${record.lessonId}`] = record;
    }
  }
  return map;
}

export async function loadAccountMeta(accountId: string): Promise<AccountMetaRecord> {
  const db = await getAccountDb();
  const existing = db ? await db.get("accountMeta", accountId) : memoryMeta.get(accountId);
  if (existing) {
    return existing;
  }
  return {
    accountId,
    resume: {
      courseId: null,
      lessonId: null,
      exerciseIndex: 0,
      revision: 0,
    },
    verifiedXpTotal: 0,
    updatedAt: new Date(0).toISOString(),
  };
}

export async function saveAccountProgressSnapshot(
  accountId: string,
  snapshot: ProgressSnapshotResponse,
): Promise<void> {
  const db = await getAccountDb();
  const meta: AccountMetaRecord = {
    accountId,
    resume: snapshot.resume,
    verifiedXpTotal: snapshot.verifiedXpTotal,
    updatedAt: new Date().toISOString(),
  };

  if (!db) {
    for (const lesson of snapshot.lessons) {
      const key = accountProgressKey(accountId, lesson.courseId, lesson.lessonId);
      memoryProgress.set(key, { ...lesson, key, accountId });
    }
    memoryMeta.set(accountId, meta);
    return;
  }

  const tx = db.transaction(["accountProgress", "accountMeta"], "readwrite");
  for (const lesson of snapshot.lessons) {
    const key = accountProgressKey(accountId, lesson.courseId, lesson.lessonId);
    await tx.objectStore("accountProgress").put({ ...lesson, key, accountId });
  }
  await tx.objectStore("accountMeta").put(meta);
  await tx.done;
}

export async function saveLocalAccountLessonProgress(
  accountId: string,
  input: {
    courseId: string;
    lessonId: string;
    lessonVersion: number;
    completedExerciseIds: string[];
    lastExerciseIndex: number;
    totalExercises: number;
  },
): Promise<AccountLessonProgressRecord> {
  const existing = await loadAccountLessonProgress(accountId, input.courseId, input.lessonId);
  const mergedCompleted = [
    ...new Set([...(existing?.completedExerciseIds ?? []), ...input.completedExerciseIds]),
  ].toSorted();
  const now = new Date().toISOString();
  const reachedComplete =
    input.totalExercises > 0 && mergedCompleted.length >= input.totalExercises;

  const record: AccountLessonProgressRecord = {
    key: accountProgressKey(accountId, input.courseId, input.lessonId),
    accountId,
    courseId: input.courseId,
    lessonId: input.lessonId,
    lessonVersion: Math.max(existing?.lessonVersion ?? 0, input.lessonVersion),
    completedExerciseIds: mergedCompleted,
    lastExerciseIndex: Math.max(existing?.lastExerciseIndex ?? 0, input.lastExerciseIndex),
    revision: (existing?.revision ?? 0) + 1,
    progressSource: "practice",
    verifiedCompleted: existing?.verifiedCompleted ?? false,
    completedAt: existing?.completedAt ?? (reachedComplete ? now : null),
    updatedAt: now,
  };

  const db = await getAccountDb();
  if (!db) {
    memoryProgress.set(record.key, record);
    return record;
  }
  await db.put("accountProgress", record);
  return record;
}

export async function enqueueAccountSave(
  accountId: string,
  input: {
    opId?: string;
    operation: CompletionOperation;
    resumeUpdate?: ResumePositionUpdate;
  },
): Promise<QueuedAccountSaveRecord> {
  const opId =
    input.opId ??
    (typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${String(Date.now())}-${String(Math.random()).slice(2)}`);

  const record: QueuedAccountSaveRecord = {
    key: accountQueueKey(accountId, opId),
    opId,
    accountId,
    operation: input.operation,
    ...(input.resumeUpdate ? { resumeUpdate: input.resumeUpdate } : {}),
    queuedAt: new Date().toISOString(),
  };

  const db = await getAccountDb();
  if (!db) {
    memoryQueue.set(record.key, record);
    return record;
  }
  await db.put("accountQueue", record);
  return record;
}

export async function loadAccountSaveQueue(accountId: string): Promise<QueuedAccountSaveRecord[]> {
  const db = await getAccountDb();
  const all = db ? await db.getAll("accountQueue") : [...memoryQueue.values()];
  return all
    .filter((item) => item.accountId === accountId)
    .toSorted((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

export async function removeAccountSaveQueueItems(
  accountId: string,
  opIds: string[],
): Promise<void> {
  if (opIds.length === 0) {
    return;
  }
  const db = await getAccountDb();
  if (!db) {
    for (const opId of opIds) {
      memoryQueue.delete(accountQueueKey(accountId, opId));
    }
    return;
  }
  const tx = db.transaction("accountQueue", "readwrite");
  for (const opId of opIds) {
    await tx.store.delete(accountQueueKey(accountId, opId));
  }
  await tx.done;
}

export async function clearAccountLocalData(accountId: string): Promise<void> {
  const db = await getAccountDb();
  if (!db) {
    for (const [key, item] of memoryDrafts.entries()) {
      if (item.accountId === accountId) memoryDrafts.delete(key);
    }
    for (const [key, item] of memoryProgress.entries()) {
      if (item.accountId === accountId) memoryProgress.delete(key);
    }
    for (const [key, item] of memoryQueue.entries()) {
      if (item.accountId === accountId) memoryQueue.delete(key);
    }
    memoryMeta.delete(accountId);
    return;
  }

  const tx = db.transaction(
    ["accountDrafts", "accountProgress", "accountQueue", "accountMeta"],
    "readwrite",
  );
  for (const item of await tx.objectStore("accountDrafts").getAll()) {
    if (item.accountId === accountId) {
      await tx.objectStore("accountDrafts").delete(item.key);
    }
  }
  for (const item of await tx.objectStore("accountProgress").getAll()) {
    if (item.accountId === accountId) {
      await tx.objectStore("accountProgress").delete(item.key);
    }
  }
  for (const item of await tx.objectStore("accountQueue").getAll()) {
    if (item.accountId === accountId) {
      await tx.objectStore("accountQueue").delete(item.key);
    }
  }
  await tx.objectStore("accountMeta").delete(accountId);
  await tx.done;
}
