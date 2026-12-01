import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  PublicCatalog,
  PublicExercise,
  PublicLessonDocument,
} from "@cappyo/content-build/types";
import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import { beforeAll, describe, expect, test } from "vitest";
import { evaluatePracticeExercise } from "../lib/exerciseGrader";
import { executeQuickJsRequest } from "./quickjsEngine";
import type { PracticeRunner } from "./types";

const currentDir = dirname(fileURLToPath(import.meta.url));
const publicContentRoot = resolve(currentDir, "../../public/content");

let quickjs: QuickJSWASMModule;
let runner: PracticeRunner;
let jsLessons: PublicLessonDocument[];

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

function findExercise(lessonId: string, exerciseId: string): PublicExercise {
  const lesson = jsLessons.find((item) => item.id === lessonId);
  const exercise = lesson?.exercises.find((item) => item.id === exerciseId);
  if (!exercise) {
    throw new Error(`Missing exercise ${lessonId}/${exerciseId}`);
  }
  return exercise;
}

beforeAll(async () => {
  quickjs = await newQuickJSWASMModuleFromVariant(RELEASE_SYNC);
  runner = {
    run(request) {
      return Promise.resolve(executeQuickJsRequest(quickjs, request));
    },
    stop() {},
    dispose() {},
  };

  const catalog = readCatalog(resolve(publicContentRoot, "catalog.json"));
  const jsCourse = catalog.courses.find((course) => course.id === "javascript");
  if (!jsCourse) {
    throw new Error("JavaScript course missing from built catalog.json");
  }
  jsLessons = jsCourse.modules.flatMap((mod) =>
    mod.lessons.map((lesson) => readLesson(resolve(publicContentRoot, lesson.assetPath))),
  );
});

describe("JavaScript course bank verification in QuickJS", () => {
  test("passes every reference solution across all 5 modules, 29 lessons, and 116 practice exercises", async () => {
    expect(jsLessons).toHaveLength(29);

    let practiceExerciseCount = 0;
    let codeCompletionCount = 0;
    let codeWritingCount = 0;
    let totalTestCases = 0;

    for (const lesson of jsLessons) {
      for (const exercise of lesson.exercises) {
        if (exercise.gradingScope === "server-checkpoint") {
          continue;
        }
        practiceExerciseCount += 1;

        if (exercise.type === "multiple-choice") {
          const correctId = exercise.practiceCheck?.correctOptionId ?? "";
          const feedback = await evaluatePracticeExercise(exercise, correctId, runner);
          expect(feedback.status, `${lesson.id} / ${exercise.id}`).toBe("correct");
          continue;
        }

        if (exercise.type === "text-completion") {
          const answer = exercise.practiceCheck?.answer ?? "";
          const feedback = await evaluatePracticeExercise(exercise, answer, runner);
          expect(feedback.status, `${lesson.id} / ${exercise.id}`).toBe("correct");
          continue;
        }

        if (exercise.type === "code-completion") {
          codeCompletionCount += 1;
          const answer = exercise.workedSolution?.answer ?? "";
          const feedback = await evaluatePracticeExercise(exercise, answer, runner);
          expect(
            feedback.status,
            `${lesson.id} / ${exercise.id} (${feedback.headline}: ${feedback.detail})`,
          ).toBe("correct");
          continue;
        }

        if (exercise.type === "code-writing") {
          codeWritingCount += 1;
          totalTestCases += exercise.tests?.length ?? 0;
          const solutionCode = exercise.workedSolution?.code ?? "";
          const feedback = await evaluatePracticeExercise(exercise, solutionCode, runner);
          expect(
            feedback.status,
            `${lesson.id} / ${exercise.id} (${feedback.headline}: ${feedback.detail})`,
          ).toBe("correct");
          expect(feedback.caseResults?.every((item) => item.passed)).toBe(true);
        }
      }
    }

    expect(practiceExerciseCount).toBe(116);
    expect(codeCompletionCount).toBe(29);
    expect(codeWritingCount).toBe(29);
    expect(totalTestCases).toBe(101);
  });

  test("rejects wrong solutions for preserveInput, returnsNewReference, expectedError, and async contracts", async () => {
    // 1. Mutates input array when preserveInput: true
    const sortExercise = findExercise("js-colecoes-02", "js-colecoes-02-writing");
    const mutatedResult = await evaluatePracticeExercise(
      sortExercise,
      "function ordenarTempos(tempos) { return tempos.sort((a, b) => a - b) }",
      runner,
    );
    expect(mutatedResult.status).toBe("incorrect");
    expect(mutatedResult.caseResults?.some((tc) => tc.error?.includes("alterou os dados"))).toBe(
      true,
    );

    // 2. Returns original object reference without mutating when returnsNewReference: true
    const cloneExercise = findExercise("js-aplicado-01", "js-aplicado-01-writing");
    const reusedRefResult = await evaluatePracticeExercise(
      cloneExercise,
      "function concluirTarefa(tarefa) { return tarefa }",
      runner,
    );
    expect(reusedRefResult.status).toBe("incorrect");
    expect(reusedRefResult.caseResults?.some((tc) => tc.error?.includes("nova referência"))).toBe(
      true,
    );

    // 3. Does not throw expected RangeError when expectedError: "RangeError"
    const errorExercise = findExercise("js-aplicado-04", "js-aplicado-04-writing");
    const missingThrowResult = await evaluatePracticeExercise(
      errorExercise,
      "function vagasDisponiveis(capacidade, ocupadas) { return capacidade - ocupadas }",
      runner,
    );
    expect(missingThrowResult.status).toBe("incorrect");
    expect(
      missingThrowResult.caseResults?.some((tc) => !tc.passed && tc.error?.includes("RangeError")),
    ).toBe(true);

    // 4. Async code-completion with wrong keyword fails cleanly
    const asyncCodeCompletion = findExercise("js-aplicado-05", "js-aplicado-05-code");
    const wrongAsyncCompletion = await evaluatePracticeExercise(
      asyncCodeCompletion,
      "typeof",
      runner,
    );
    expect(wrongAsyncCompletion.status).toBe("incorrect");

    // 5. Async code-writing with wrong value fails cleanly
    const asyncWriting = findExercise("js-aplicado-05", "js-aplicado-05-writing");
    const wrongAsyncWriting = await evaluatePracticeExercise(
      asyncWriting,
      "async function somarPontosAsync(manha, tarde) { return 0 }",
      runner,
    );
    expect(wrongAsyncWriting.status).toBe("incorrect");
  });
});
