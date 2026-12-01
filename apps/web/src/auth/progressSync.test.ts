import { afterEach, describe, expect, test } from "vitest";
import {
  clearAccountLocalData,
  enqueueAccountSave,
  loadAccountDrafts,
  loadAccountSaveQueue,
  saveAccountDraft,
} from "../storage/accountStore";
import { saveLessonProgress } from "../storage/guestStore";
import {
  getAccountSyncState,
  hydrateAccountProgressAndReplay,
  importGuestProgressIntoAccount,
  replayAccountSaveQueue,
  resetAccountSyncContext,
} from "./progressSync";

afterEach(async () => {
  resetAccountSyncContext(undefined);
  await clearAccountLocalData("acct-a");
  await clearAccountLocalData("acct-b");
});

describe("account-scoped progress sync, switching isolation, conflict recovery, and deletion race", () => {
  test("isolates queued saves per account and ignores late responses after account switch", async () => {
    resetAccountSyncContext("acct-a");
    await enqueueAccountSave("acct-a", {
      opId: "op-a-1",
      operation: {
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        lessonVersion: 1,
        completedExerciseIds: ["js-fundamentos-01-choice"],
        lastExerciseIndex: 1,
        totalExercises: 4,
      },
    });

    let markFetchStarted!: () => void;
    const fetchStarted = new Promise<void>((resolve) => {
      markFetchStarted = resolve;
    });
    let resolveLateResponse!: (response: Response) => void;
    const delayedFetch: typeof globalThis.fetch = () => {
      markFetchStarted();
      return new Promise<Response>((resolve) => {
        resolveLateResponse = resolve;
      });
    };

    // Start replay under Account A, wait until HTTP request is genuinely in-flight, then switch to Account B
    const replayPromise = replayAccountSaveQueue("acct-a", "token-a", delayedFetch);
    await fetchStarted;
    resetAccountSyncContext("acct-b");

    // Late response for Account A arrives AFTER switching to Account B
    resolveLateResponse(
      new Response(
        JSON.stringify({
          lessons: [
            {
              courseId: "javascript",
              lessonId: "js-fundamentos-01",
              lessonVersion: 1,
              completedExerciseIds: ["js-fundamentos-01-choice"],
              lastExerciseIndex: 1,
              revision: 1,
              progressSource: "practice",
              verifiedCompleted: false,
              completedAt: null,
              updatedAt: "2026-12-01T10:00:00Z",
            },
          ],
          resume: {
            courseId: "javascript",
            lessonId: "js-fundamentos-01",
            exerciseIndex: 1,
            revision: 1,
          },
          resumeConflict: false,
          verifiedXpTotal: 0,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const applied = await replayPromise;
    expect(applied).toBe(false);
    // Account B state must stay completely unpolluted by Account A's late response
    expect(getAccountSyncState().accountId).toBe("acct-b");
    expect(Object.keys(getAccountSyncState().lessons)).toHaveLength(0);
    // Account A's queued item stays scoped to Account A (never replayed under Account B)
    expect(await loadAccountSaveQueue("acct-a")).toHaveLength(1);
    expect(await loadAccountSaveQueue("acct-b")).toHaveLength(0);

    // Hydrating Account B must NEVER replay Account A's queue
    let seenUrlsForB: string[] = [];
    const okB = await hydrateAccountProgressAndReplay("acct-b", "token-b", async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      seenUrlsForB.push(url);
      return new Response(
        JSON.stringify({
          lessons: [],
          resume: { courseId: null, lessonId: null, exerciseIndex: 0, revision: 0 },
          verifiedXpTotal: 0,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    expect(okB).toBe(true);
    expect(seenUrlsForB.every((url) => url.endsWith("/api/v1/progress"))).toBe(true);
    expect(await loadAccountSaveQueue("acct-a")).toHaveLength(1);
  });

  test("preserves local drafts on two-device stale resume conflict and clears queue on deletion race (410)", async () => {
    resetAccountSyncContext("acct-a");
    await saveAccountDraft("acct-a", {
      courseId: "javascript",
      lessonId: "js-fundamentos-01",
      exerciseId: "js-fundamentos-01-writing",
      exerciseVersion: 1,
      value: "function lugaresLivres(t, r) { return t - r; }",
    });
    await enqueueAccountSave("acct-a", {
      opId: "op-conflict",
      operation: {
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        lessonVersion: 1,
        completedExerciseIds: ["js-fundamentos-01-code"],
        lastExerciseIndex: 2,
        totalExercises: 4,
      },
      resumeUpdate: {
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseIndex: 2,
        expectedRevision: 0,
      },
    });

    const synced = await replayAccountSaveQueue(
      "acct-a",
      "token-a",
      async () =>
        new Response(
          JSON.stringify({
            lessons: [
              {
                courseId: "javascript",
                lessonId: "js-fundamentos-01",
                lessonVersion: 1,
                completedExerciseIds: ["js-fundamentos-01-choice", "js-fundamentos-01-code"],
                lastExerciseIndex: 2,
                revision: 2,
                progressSource: "practice",
                verifiedCompleted: false,
                completedAt: null,
                updatedAt: "2026-12-01T10:05:00Z",
              },
            ],
            resume: {
              courseId: "sql",
              lessonId: "sql-intro-01",
              exerciseIndex: 3,
              revision: 4,
            },
            resumeConflict: true,
            verifiedXpTotal: 0,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    expect(synced).toBe(true);
    expect(getAccountSyncState().resumeConflict).toBe(true);
    expect(getAccountSyncState().resume?.courseId).toBe("sql");
    expect(getAccountSyncState().resume?.revision).toBe(4);
    // Local draft on this device must stay preserved despite the stale resume conflict!
    const drafts = await loadAccountDrafts("acct-a", "javascript", "js-fundamentos-01");
    expect(drafts["js-fundamentos-01-writing"]).toContain("return t - r");

    // Simulate a subsequent save racing with account deletion (410 account_deleting)
    await enqueueAccountSave("acct-a", {
      opId: "op-race",
      operation: {
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        lessonVersion: 1,
        completedExerciseIds: ["js-fundamentos-01-writing"],
        lastExerciseIndex: 3,
        totalExercises: 4,
      },
    });
    const raceResult = await replayAccountSaveQueue(
      "acct-a",
      "token-a",
      async () =>
        new Response(
          JSON.stringify({
            code: "account_deleting",
            message: "Esta conta está em processo de exclusão.",
          }),
          { status: 410, headers: { "content-type": "application/json" } },
        ),
    );
    expect(raceResult).toBe(false);
    expect(getAccountSyncState().status).toBe("deleting");
    expect(await loadAccountSaveQueue("acct-a")).toHaveLength(0);
  });

  test("explicit guest import sends local guest progress as personal progress with 0 verified XP", async () => {
    await saveLessonProgress({
      courseId: "sql",
      lessonId: "sql-intro-01",
      lessonVersion: 1,
      completedExerciseIds: ["sql-intro-01-choice", "sql-intro-01-text"],
      lastExerciseIndex: 1,
      totalExercises: 4,
    });

    resetAccountSyncContext("acct-b");
    const result = await importGuestProgressIntoAccount(
      "acct-b",
      "token-b",
      async () =>
        new Response(
          JSON.stringify({
            importedCount: 1,
            lessons: [
              {
                courseId: "sql",
                lessonId: "sql-intro-01",
                lessonVersion: 1,
                completedExerciseIds: ["sql-intro-01-choice", "sql-intro-01-text"],
                lastExerciseIndex: 1,
                revision: 1,
                progressSource: "imported_guest",
                verifiedCompleted: false,
                completedAt: null,
                updatedAt: "2026-12-01T10:10:00Z",
              },
            ],
            resume: { courseId: null, lessonId: null, exerciseIndex: 0, revision: 0 },
            verifiedXpAwarded: 0,
            verifiedXpTotal: 0,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

    expect(result.ok).toBe(true);
    expect(result.importedCount).toBe(1);
    expect(result.verifiedXpAwarded).toBe(0);
    expect(getAccountSyncState().verifiedXpTotal).toBe(0);
    expect(getAccountSyncState().lessons["sql:sql-intro-01"]?.progressSource).toBe(
      "imported_guest",
    );
  });
});
