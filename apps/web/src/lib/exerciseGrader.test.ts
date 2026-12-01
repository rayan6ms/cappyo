import type { PublicExercise } from "@cappyo/content-build/types";
import { describe, expect, test } from "vitest";
import type { PracticeRunner, RunnerResult } from "../runners/types";
import { evaluatePracticeExercise } from "./exerciseGrader";

function mockRunner(result: Partial<RunnerResult>): PracticeRunner {
  return {
    run: () =>
      Promise.resolve({
        ok: true,
        passed: false,
        output: [],
        durationMs: 5,
        ...result,
      }),
    stop() {},
    dispose() {},
  };
}

describe("evaluatePracticeExercise", () => {
  test("grades multiple-choice and rejects wrong option", async () => {
    const exercise: PublicExercise = {
      id: "ex-choice",
      version: 1,
      type: "multiple-choice",
      title: "Escolha",
      question: "Qual permite reatribuição?",
      gradingScope: "practice",
      options: [
        { id: "a", label: "const", value: "const" },
        { id: "b", label: "let", value: "let" },
      ],
      practiceCheck: { correctOptionId: "b" },
      workedSolution: { explanation: "Use let para reatribuir." },
    };

    const wrong = await evaluatePracticeExercise(exercise, "a", mockRunner({}));
    expect(wrong.status).toBe("incorrect");

    const right = await evaluatePracticeExercise(exercise, "b", mockRunner({}));
    expect(right.status).toBe("correct");
    expect(right.detail).toContain("Use let");
  });

  test("preserves case sensitivity on text-completion", async () => {
    const exercise: PublicExercise = {
      id: "ex-text",
      version: 1,
      type: "text-completion",
      title: "Lacuna",
      question: "Complete",
      gradingScope: "practice",
      content: "{{blank}} limite = 12",
      caseSensitive: true,
      practiceCheck: { answer: "const", caseSensitive: true },
      workedSolution: { explanation: "const fixa a referência." },
    };

    const wrongCase = await evaluatePracticeExercise(exercise, "CONST", mockRunner({}));
    expect(wrongCase.status).toBe("incorrect");

    const right = await evaluatePracticeExercise(exercise, " const ", mockRunner({}));
    expect(right.status).toBe("correct");
  });

  test("surfaces timeout and abort states cleanly for executable exercises", async () => {
    const exercise: PublicExercise = {
      id: "ex-writing",
      version: 1,
      type: "code-writing",
      title: "Desafio",
      question: "Retorne total - reservas",
      gradingScope: "practice",
      language: "javascript",
      instructions: ["Retorne um número."],
      functionName: "lugaresLivres",
      async: false,
      initialCode: "function lugaresLivres(total, reservas) {}",
      tests: [{ label: "Básico", args: [10, 3], expected: 7 }],
    };

    const timedOut = await evaluatePracticeExercise(
      exercise,
      "function lugaresLivres() { while (true) {} }",
      mockRunner({ ok: false, passed: false, timedOut: true }),
    );
    expect(timedOut.status).toBe("timeout");

    const aborted = await evaluatePracticeExercise(
      exercise,
      "function lugaresLivres() { while (true) {} }",
      mockRunner({ ok: false, passed: false, aborted: true }),
    );
    expect(aborted.status).toBe("aborted");
  });
});
