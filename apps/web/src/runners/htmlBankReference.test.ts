// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  PublicCatalog,
  PublicExercise,
  PublicLessonDocument,
} from "@cappyo/content-build/types";
import { beforeAll, describe, expect, test } from "vitest";
import { evaluatePracticeExercise } from "../lib/exerciseGrader";
import { evaluateDomChecks, sanitizePreviewMarkup } from "@cappyo/content-build/dom";
import type { PracticeRunner } from "./types";

const currentDir = dirname(fileURLToPath(import.meta.url));
const publicContentRoot = resolve(currentDir, "../../public/content");

let runner: PracticeRunner;
let htmlLessons: PublicLessonDocument[];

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
  const lesson = htmlLessons.find((item) => item.id === lessonId);
  const exercise = lesson?.exercises.find((item) => item.id === exerciseId);
  if (!exercise) {
    throw new Error(`Missing HTML exercise ${lessonId}/${exerciseId}`);
  }
  return exercise;
}

beforeAll(() => {
  runner = {
    run(request) {
      const checks = request.domChecks ?? [];
      const parseMode = request.parseMode ?? "fragment";
      const result = evaluateDomChecks(request.code, parseMode, checks, document);
      return Promise.resolve({
        ok: true,
        passed: result.passed,
        output: [],
        caseResults: result.caseResults,
        durationMs: 0,
      });
    },
    stop() {},
    dispose() {},
  };

  const catalog = readCatalog(resolve(publicContentRoot, "catalog.json"));
  const htmlCourse = catalog.courses.find((course) => course.id === "html");
  if (!htmlCourse) {
    throw new Error("HTML course missing from built catalog.json");
  }
  htmlLessons = htmlCourse.modules.flatMap((mod) =>
    mod.lessons.map((lesson) => readLesson(resolve(publicContentRoot, lesson.assetPath))),
  );
});

describe("HTML course bank verification against DOM contract", () => {
  test("passes every reference solution across all 5 modules, 29 lessons, 116 practice exercises, and 178 DOM checks", async () => {
    expect(htmlLessons).toHaveLength(29);

    let totalExercises = 0;
    let codeCompletionCount = 0;
    let codeWritingCount = 0;
    let totalDomChecks = 0;

    for (const lesson of htmlLessons) {
      for (const exercise of lesson.exercises) {
        totalExercises += 1;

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
          totalDomChecks += exercise.practiceCheck?.domChecks?.length ?? 0;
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
          totalDomChecks += exercise.domChecks?.length ?? 0;
          const solutionCode = exercise.workedSolution?.code ?? "";
          const feedback = await evaluatePracticeExercise(exercise, solutionCode, runner);
          expect(
            feedback.status,
            `${lesson.id} / ${exercise.id} (${feedback.headline}: ${feedback.detail})`,
          ).toBe("correct");
          expect(feedback.caseResults?.every((tc) => tc.passed)).toBe(true);
        }
      }
    }

    expect(totalExercises).toBe(116);
    expect(codeCompletionCount).toBe(29);
    expect(codeWritingCount).toBe(29);
    expect(totalDomChecks).toBe(178);
  });

  test("accepts normalized viewport, charset, lang, srcset, and wrapped labels while rejecting broken accessibility and order", async () => {
    // 1. Document with uppercase UTF-8, lowercase pt-br, and initial-scale=1.0 passes normalization
    const docExercise = findExercise("html-fundamentos-04", "html-fundamentos-04-writing");
    const normalizedDoc = await evaluatePracticeExercise(
      docExercise,
      `<!DOCTYPE html>
<html lang="pt-br">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Observatório aberto</title>
</head>
<body>
  <h1>Noite de observação</h1>
</body>
</html>`,
      runner,
    );
    expect(normalizedDoc.status).toBe("correct");

    // 2. Missing doctype fails cleanly
    const missingDoctype = await evaluatePracticeExercise(
      docExercise,
      `<html lang="pt-BR"><head><meta charset="utf-8"><title>Observatório aberto</title></head><body><h1>Noite de observação</h1></body></html>`,
      runner,
    );
    expect(missingDoctype.status).toBe("incorrect");

    // 3. Control inside disabled fieldset fails enabled: true check
    const fieldsetExercise = findExercise("html-formularios-05", "html-formularios-05-writing");
    const disabledFieldset = await evaluatePracticeExercise(
      fieldsetExercise,
      `<form>
  <fieldset disabled>
    <legend>Tipo de ingresso</legend>
    <input type="radio" id="individual" name="ingresso" value="individual">
    <label for="individual">Individual</label>
    <input type="radio" id="dupla" name="ingresso" value="dupla">
    <label for="dupla">Dupla</label>
  </fieldset>
</form>`,
      runner,
    );
    expect(disabledFieldset.status).toBe("incorrect");

    // 4. Button placed before checkbox fails `after` document-order check
    const orderExercise = findExercise("html-formularios-06", "html-formularios-06-writing");
    const wrongOrder = await evaluatePracticeExercise(
      orderExercise,
      `<form>
  <button type="submit">Salvar preferências</button>
  <input type="checkbox" id="calendario" name="calendario" value="sim">
  <label for="calendario">Receber o calendário</label>
</form>`,
      runner,
    );
    expect(wrongOrder.status).toBe("incorrect");

    // 5. Unassociated label fails associatedLabels check
    const labelExercise = findExercise("html-formularios-01", "html-formularios-01-writing");
    const unassociatedLabel = await evaluatePracticeExercise(
      labelExercise,
      `<form><label for="outro">Nome</label><input type="text" id="nome" name="nome"></form>`,
      runner,
    );
    expect(unassociatedLabel.status).toBe("incorrect");
  });

  test("sanitizes preview markup by stripping scripts/handlers and rewriting ./fixtures/ URLs while preserving #id links", () => {
    const sanitized = sanitizePreviewMarkup(
      `<a href="#inscricao">Ir</a>
       <img src="./fixtures/mapa-480.png" srcset="./fixtures/mapa-960.png 2x" alt="Mapa" onclick="alert(1)">
       <script>window.pwned = true;</script>
       <a href="javascript:alert(1)">Bad</a>`,
      "fragment",
      "/courses/html/fixtures/",
      document,
    );
    expect(sanitized).toContain('href="#inscricao"');
    expect(sanitized).toContain('src="/courses/html/fixtures/mapa-480.png"');
    expect(sanitized).toContain('srcset="/courses/html/fixtures/mapa-960.png 2x"');
    expect(sanitized).not.toContain("<script");
    expect(sanitized).not.toContain("onclick");
    expect(sanitized).not.toContain("javascript:");
  });
});
