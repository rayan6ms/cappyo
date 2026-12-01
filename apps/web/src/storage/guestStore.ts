import { openDB, type DBSchema, type IDBPDatabase } from "idb";

interface GuestDraftRecord {
  key: string;
  courseId: string;
  lessonId: string;
  exerciseId: string;
  exerciseVersion: number;
  value: string;
  updatedAt: string;
}

export interface GuestLessonProgressRecord {
  key: string;
  courseId: string;
  lessonId: string;
  lessonVersion: number;
  completedExerciseIds: string[];
  lastExerciseIndex: number;
  completedAt?: string;
  updatedAt: string;
}

interface GuestDBSchema extends DBSchema {
  drafts: {
    key: string;
    value: GuestDraftRecord;
  };
  progress: {
    key: string;
    value: GuestLessonProgressRecord;
  };
}

const DB_NAME = "cappyo-guest";
const DB_VERSION = 1;

const memoryDrafts = new Map<string, GuestDraftRecord>();
const memoryProgress = new Map<string, GuestLessonProgressRecord>();

let dbPromise: Promise<IDBPDatabase<GuestDBSchema> | null> | undefined;

function draftKey(courseId: string, lessonId: string, exerciseId: string): string {
  return `${courseId}:${lessonId}:${exerciseId}`;
}

function progressKey(courseId: string, lessonId: string): string {
  return `${courseId}:${lessonId}`;
}

function getGuestDb(): Promise<IDBPDatabase<GuestDBSchema> | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  dbPromise ??= openDB<GuestDBSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("drafts")) {
        db.createObjectStore("drafts", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("progress")) {
        db.createObjectStore("progress", { keyPath: "key" });
      }
    },
  }).catch(() => null);
  return dbPromise;
}

export async function loadLessonDrafts(
  courseId: string,
  lessonId: string,
): Promise<Record<string, string>> {
  const prefix = `${courseId}:${lessonId}:`;
  const result: Record<string, string> = {};
  const db = await getGuestDb();
  if (!db) {
    for (const record of memoryDrafts.values()) {
      if (record.key.startsWith(prefix)) {
        result[record.exerciseId] = record.value;
      }
    }
    return result;
  }

  const all = await db.getAll("drafts");
  for (const record of all) {
    if (record.key.startsWith(prefix)) {
      result[record.exerciseId] = record.value;
    }
  }
  return result;
}

export async function saveExerciseDraft(input: {
  courseId: string;
  lessonId: string;
  exerciseId: string;
  exerciseVersion: number;
  value: string;
}): Promise<void> {
  const record: GuestDraftRecord = {
    key: draftKey(input.courseId, input.lessonId, input.exerciseId),
    courseId: input.courseId,
    lessonId: input.lessonId,
    exerciseId: input.exerciseId,
    exerciseVersion: input.exerciseVersion,
    value: input.value,
    updatedAt: new Date().toISOString(),
  };
  const db = await getGuestDb();
  if (!db) {
    memoryDrafts.set(record.key, record);
    return;
  }
  await db.put("drafts", record);
}

export async function loadLessonProgress(
  courseId: string,
  lessonId: string,
): Promise<GuestLessonProgressRecord | undefined> {
  const key = progressKey(courseId, lessonId);
  const db = await getGuestDb();
  if (!db) {
    return memoryProgress.get(key);
  }
  return db.get("progress", key);
}

export async function loadAllLessonProgress(): Promise<Record<string, GuestLessonProgressRecord>> {
  const map: Record<string, GuestLessonProgressRecord> = {};
  const db = await getGuestDb();
  if (!db) {
    for (const [key, value] of memoryProgress.entries()) {
      map[key] = value;
    }
    return map;
  }
  const all = await db.getAll("progress");
  for (const item of all) {
    map[item.key] = item;
  }
  return map;
}

export async function saveLessonProgress(input: {
  courseId: string;
  lessonId: string;
  lessonVersion: number;
  completedExerciseIds: string[];
  lastExerciseIndex: number;
  totalExercises: number;
}): Promise<GuestLessonProgressRecord> {
  const key = progressKey(input.courseId, input.lessonId);
  const uniqueCompleted = [...new Set(input.completedExerciseIds)];
  const now = new Date().toISOString();
  const existing = await loadLessonProgress(input.courseId, input.lessonId);
  const isComplete = input.totalExercises > 0 && uniqueCompleted.length >= input.totalExercises;

  const record: GuestLessonProgressRecord = {
    key,
    courseId: input.courseId,
    lessonId: input.lessonId,
    lessonVersion: input.lessonVersion,
    completedExerciseIds: uniqueCompleted,
    lastExerciseIndex: input.lastExerciseIndex,
    ...(isComplete ? { completedAt: existing?.completedAt ?? now } : {}),
    updatedAt: now,
  };

  const db = await getGuestDb();
  if (!db) {
    memoryProgress.set(key, record);
    return record;
  }
  await db.put("progress", record);
  return record;
}
