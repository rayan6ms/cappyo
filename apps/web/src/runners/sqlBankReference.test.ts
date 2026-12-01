import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  PublicCatalog,
  PublicExercise,
  PublicLessonDocument,
} from "@cappyo/content-build/types";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { beforeAll, describe, expect, test } from "vitest";
import { evaluatePracticeExercise } from "../lib/exerciseGrader";
import { executeSqlRequest } from "./sqljsEngine";
import type { PracticeRunner } from "./types";

const currentDir = dirname(fileURLToPath(import.meta.url));
const publicContentRoot = resolve(currentDir, "../../public/content");

let SQL: SqlJsStatic;
let runner: PracticeRunner;
let sqlLessons: PublicLessonDocument[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCatalog(value: unknown): value is PublicCatalog {
  return isRecord(value) && value["schemaVersion"] === 1 && Array.isArray(value["courses"]);
}

function isLessonDocument(value: unknown): value is PublicLessonDocument {
  return (
    isRecord(value) &&
    value["schemaVersion"] === 1 &&
    typeof value["id"] === "string" &&
    Array.isArray(value["exercises"])
  );
}

function readCatalog(filePath: string): PublicCatalog {
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (!isCatalog(parsed)) {
    throw new Error(`Invalid catalog JSON at ${filePath}`);
  }
  return parsed;
}

function readLesson(filePath: string): PublicLessonDocument {
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (!isLessonDocument(parsed)) {
    throw new Error(`Invalid lesson JSON at ${filePath}`);
  }
  return parsed;
}

function loadFixtures(
  lesson: PublicLessonDocument,
  exercise: PublicExercise,
): Record<string, string> {
  const all = [...lesson.fixtures, ...(exercise.fixtures ?? [])];
  const entries = all.map((fixture) => [
    fixture.id,
    readFileSync(resolve(publicContentRoot, fixture.assetPath), "utf8"),
  ]);
  return Object.fromEntries(entries);
}

function findLessonAndExercise(
  lessonId: string,
  exerciseId: string,
): { lesson: PublicLessonDocument; exercise: PublicExercise } {
  const lesson = sqlLessons.find((item) => item.id === lessonId);
  const exercise = lesson?.exercises.find((item) => item.id === exerciseId);
  if (!lesson || !exercise) {
    throw new Error(`Missing SQL exercise ${lessonId}/${exerciseId}`);
  }
  return { lesson, exercise };
}

beforeAll(async () => {
  const wasmBuffer = readFileSync(new URL(import.meta.resolve("sql.js/dist/sql-wasm.wasm")));
  const wasmBinary = wasmBuffer.buffer.slice(
    wasmBuffer.byteOffset,
    wasmBuffer.byteOffset + wasmBuffer.byteLength,
  );
  SQL = await initSqlJs({ wasmBinary });
  runner = {
    run(request) {
      return Promise.resolve(executeSqlRequest(SQL, request));
    },
    stop() {},
    dispose() {},
  };

  const catalog = readCatalog(resolve(publicContentRoot, "catalog.json"));
  const sqlCourse = catalog.courses.find((course) => course.id === "sql");
  if (!sqlCourse) {
    throw new Error("SQL course missing from built catalog.json");
  }
  sqlLessons = sqlCourse.modules.flatMap((mod) =>
    mod.lessons.map((lesson) => readLesson(resolve(publicContentRoot, lesson.assetPath))),
  );
});

describe("SQL course bank verification in sql.js WASM", () => {
  test("passes every reference solution across all 5 modules, 29 lessons, and 116 practice exercises", async () => {
    expect(sqlLessons).toHaveLength(29);

    let totalExercises = 0;
    let codeCompletionCount = 0;
    let codeWritingCount = 0;

    for (const lesson of sqlLessons) {
      for (const exercise of lesson.exercises) {
        totalExercises += 1;
        const fixtures = loadFixtures(lesson, exercise);

        if (exercise.type === "multiple-choice") {
          const correctId = exercise.practiceCheck?.correctOptionId ?? "";
          const feedback = await evaluatePracticeExercise(exercise, correctId, runner, fixtures);
          expect(feedback.status, `${lesson.id} / ${exercise.id}`).toBe("correct");
          continue;
        }

        if (exercise.type === "text-completion") {
          const answer = exercise.practiceCheck?.answer ?? "";
          const feedback = await evaluatePracticeExercise(exercise, answer, runner, fixtures);
          expect(feedback.status, `${lesson.id} / ${exercise.id}`).toBe("correct");
          continue;
        }

        if (exercise.type === "code-completion") {
          codeCompletionCount += 1;
          const answer = exercise.workedSolution?.answer ?? "";
          const feedback = await evaluatePracticeExercise(exercise, answer, runner, fixtures);
          expect(
            feedback.status,
            `${lesson.id} / ${exercise.id} (${feedback.headline}: ${feedback.detail})`,
          ).toBe("correct");
          continue;
        }

        if (exercise.type === "code-writing") {
          codeWritingCount += 1;
          const solutionCode = exercise.workedSolution?.code ?? "";
          const feedback = await evaluatePracticeExercise(exercise, solutionCode, runner, fixtures);
          expect(
            feedback.status,
            `${lesson.id} / ${exercise.id} (${feedback.headline}: ${feedback.detail})`,
          ).toBe("correct");
        }
      }
    }

    expect(totalExercises).toBe(116);
    expect(codeCompletionCount).toBe(29);
    expect(codeWritingCount).toBe(29);
  });

  test("accepts valid alternate queries, schema styles, transaction syntax, flexible aliases, and tie-breaking orders", async () => {
    const validAlternatives: Array<[string, string, string]> = [
      [
        "sql-intro-01",
        "sql-intro-01-writing",
        "SELECT name, email FROM users WHERE active = 1 ORDER BY name;",
      ],
      [
        "where-02",
        "where-02-writing",
        "SELECT title FROM products WHERE price >= 40 AND price <= 90;",
      ],
      ["ddl-01", "ddl-01-code", "INT"],
      [
        "ddl-01",
        "ddl-01-writing",
        "CREATE TABLE lessons_demo (id INT PRIMARY KEY, title TEXT NOT NULL);",
      ],
      ["ddl-03", "ddl-03-writing", "ALTER TABLE products ADD featured INTEGER DEFAULT 0;"],
      [
        "ddl-04",
        "ddl-04-writing",
        "CREATE TABLE reviews (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), product_id INTEGER REFERENCES products(id));",
      ],
      ["dml-04", "dml-04-writing", "BEGIN; UPDATE products SET stock = 0 WHERE id = 2; COMMIT;"],
      [
        "join-04",
        "join-04-writing",
        "SELECT u.name, COUNT(o.id) AS total_pedidos FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY total_pedidos DESC, u.name DESC;",
      ],
      [
        "join-05",
        "join-05-writing",
        "SELECT u.name, IFNULL(SUM(o.total), 0) AS gasto FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY gasto DESC, u.name DESC;",
      ],
      [
        "join-06",
        "join-06-writing",
        "SELECT u.name, AVG(o.total) AS ticket_medio FROM users u JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY ticket_medio DESC;",
      ],
    ];

    for (const [lessonId, exerciseId, query] of validAlternatives) {
      const { lesson, exercise } = findLessonAndExercise(lessonId, exerciseId);
      const fixtures = loadFixtures(lesson, exercise);
      const feedback = await evaluatePracticeExercise(exercise, query, runner, fixtures);
      expect(
        feedback.status,
        `${lessonId}/${exerciseId} valid alt (${feedback.headline}: ${feedback.detail})`,
      ).toBe("correct");
    }
  });

  test("rejects wrong queries, missing transactions, unsafe mutations, incomplete schemas, and wrong ordering", async () => {
    const invalidAttempts: Array<[string, string, string]> = [
      // Required alias explicitly requested in prompt
      ["sql-intro-02", "sql-intro-02-writing", "SELECT name AS nome, email FROM users;"],
      // Wrong operator on zero-stock fixture
      ["dml-03", "dml-03-code", "<"],
      // Missing WHERE mutates all rows
      ["dml-02", "dml-02-writing", "UPDATE products SET stock = stock + 10;"],
      // dml-04-writing without explicit transaction
      ["dml-04", "dml-04-writing", "UPDATE products SET stock = 0 WHERE id = 2;"],
      // dml-04-writing uncommitted transaction
      [
        "dml-04",
        "dml-04-writing",
        "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 2;",
      ],
      // dml-04-writing rolled-back transaction
      [
        "dml-04",
        "dml-04-writing",
        "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 2; ROLLBACK;",
      ],
      // dml-04-writing wrong row inside committed transaction
      [
        "dml-04",
        "dml-04-writing",
        "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 1; COMMIT;",
      ],
      // Missing NOT NULL constraint
      [
        "ddl-02",
        "ddl-02-writing",
        "CREATE TABLE enrollments (id INTEGER PRIMARY KEY, user_id INTEGER, status TEXT);",
      ],
      // Missing second foreign key
      [
        "ddl-04",
        "ddl-04-writing",
        "CREATE TABLE reviews (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), product_id INTEGER);",
      ],
      // Wrong index name
      ["ddl-06", "ddl-06-writing", "CREATE INDEX idx_wrong ON users(email);"],
      // INNER JOIN drops users with zero orders
      [
        "join-04",
        "join-04-writing",
        "SELECT u.name, COUNT(o.id) AS order_count FROM users u INNER JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY order_count DESC;",
      ],
      // Wrong sort order (ASC instead of DESC)
      [
        "join-04",
        "join-04-writing",
        "SELECT u.name, COUNT(o.id) AS order_count FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY order_count ASC;",
      ],
      // Missing COALESCE leaves NULL instead of 0
      [
        "join-05",
        "join-05-writing",
        "SELECT u.name, SUM(o.total) AS total_spent FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY total_spent DESC;",
      ],
    ];

    for (const [lessonId, exerciseId, query] of invalidAttempts) {
      const { lesson, exercise } = findLessonAndExercise(lessonId, exerciseId);
      const fixtures = loadFixtures(lesson, exercise);
      const feedback = await evaluatePracticeExercise(exercise, query, runner, fixtures);
      expect(feedback.status, `${lessonId}/${exerciseId} should fail`).toBe("incorrect");
    }
  });
});
