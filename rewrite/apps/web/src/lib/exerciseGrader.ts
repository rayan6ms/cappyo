import type { PublicExercise } from "@cappyo/content-build/types";
import type { PracticeRunner, RunnerCaseResult } from "../runners/types";

export interface ExerciseFeedback {
  status: "correct" | "incorrect" | "error" | "timeout" | "aborted";
  headline: string;
  detail: string;
  output?: string[];
  actualValue?: unknown;
  caseResults?: RunnerCaseResult[];
}

export async function evaluatePracticeExercise(
  exercise: PublicExercise,
  rawAnswer: string,
  runner: PracticeRunner,
): Promise<ExerciseFeedback> {
  switch (exercise.type) {
    case "multiple-choice": {
      if (!rawAnswer) {
        return {
          status: "incorrect",
          headline: "Escolha uma alternativa",
          detail: "Selecione uma das opções antes de verificar.",
        };
      }
      const correctId = exercise.practiceCheck?.correctOptionId;
      if (rawAnswer === correctId) {
        return {
          status: "correct",
          headline: "Resposta correta!",
          detail: exercise.workedSolution?.explanation ?? "Você acertou esta atividade.",
        };
      }
      return {
        status: "incorrect",
        headline: "Ainda não é essa opção",
        detail: "Revise a diferença entre os conceitos da explicação e tente outra alternativa.",
      };
    }

    case "text-completion": {
      const expected = exercise.practiceCheck?.answer ?? "";
      const caseSensitive = exercise.practiceCheck?.caseSensitive ?? true;
      const trimmed = rawAnswer.trim();
      if (!trimmed) {
        return {
          status: "incorrect",
          headline: "Preencha a lacuna",
          detail: "Digite sua resposta antes de verificar.",
        };
      }
      const matches = caseSensitive
        ? trimmed === expected
        : trimmed.toLowerCase() === expected.toLowerCase();
      if (matches) {
        return {
          status: "correct",
          headline: "Lacuna correta!",
          detail:
            exercise.workedSolution?.explanation ?? "A resposta completa o trecho corretamente.",
        };
      }
      return {
        status: "incorrect",
        headline: "Revise a palavra-chave",
        detail: caseSensitive
          ? "Verifique letras maiúsculas e minúsculas e tente novamente."
          : "O termo informado não corresponde ao esperado. Tente novamente.",
      };
    }

    case "code-completion": {
      const trimmed = rawAnswer.trim();
      if (!trimmed) {
        return {
          status: "incorrect",
          headline: "Complete o código",
          detail: "Digite o trecho que substitui a lacuna antes de executar.",
        };
      }
      const assembled = exercise.code.replace("{{blank}}", trimmed);
      const runResult = await runner.run({
        kind: "code-completion",
        code: assembled,
        expected: exercise.practiceCheck?.expected,
      });

      if (runResult.aborted) {
        return {
          status: "aborted",
          headline: "Execução interrompida",
          detail: runResult.error ?? "Você parou a execução. Ajuste o código e tente novamente.",
          output: runResult.output,
        };
      }
      if (runResult.timedOut) {
        return {
          status: "timeout",
          headline: "Tempo limite excedido",
          detail:
            runResult.error ??
            "A execução demorou demais e foi reiniciada para você tentar novamente.",
          output: runResult.output,
        };
      }
      if (!runResult.ok) {
        return {
          status: "error",
          headline: "Erro ao executar o código",
          detail: runResult.error ?? "Verifique a sintaxe e tente novamente.",
          output: runResult.output,
        };
      }
      if (runResult.passed) {
        return {
          status: "correct",
          headline: "Código executado com sucesso!",
          detail:
            exercise.workedSolution?.explanation ??
            `O trecho avaliou para ${JSON.stringify(exercise.practiceCheck?.expected)}.`,
          output: runResult.output,
          actualValue: runResult.value,
        };
      }
      return {
        status: "incorrect",
        headline: "Resultado diferente do esperado",
        detail: `Esperado: ${JSON.stringify(exercise.practiceCheck?.expected)}. Obtido: ${JSON.stringify(runResult.value)}.`,
        output: runResult.output,
        actualValue: runResult.value,
      };
    }

    case "code-writing": {
      if (!rawAnswer.trim()) {
        return {
          status: "incorrect",
          headline: "Escreva sua solução",
          detail: "Implemente a função no editor antes de executar os testes.",
        };
      }
      const runResult = await runner.run({
        kind: "code-writing",
        code: rawAnswer,
        functionName: exercise.functionName,
        async: exercise.async,
        tests: exercise.tests,
      });

      if (runResult.aborted) {
        return {
          status: "aborted",
          headline: "Execução interrompida",
          detail: runResult.error ?? "Você parou a execução. Ajuste a função e tente novamente.",
          output: runResult.output,
        };
      }
      if (runResult.timedOut) {
        return {
          status: "timeout",
          headline: "Tempo limite excedido",
          detail:
            runResult.error ??
            "A execução foi interrompida por limite de tempo e o ambiente foi reiniciado.",
          output: runResult.output,
        };
      }
      if (!runResult.ok) {
        return {
          status: "error",
          headline: "Erro ao executar sua função",
          detail: runResult.error ?? "Verifique a sintaxe e tente novamente.",
          output: runResult.output,
        };
      }
      if (runResult.passed) {
        return {
          status: "correct",
          headline: "Todos os testes passaram!",
          detail:
            exercise.workedSolution?.explanation ?? "Sua solução atendeu todos os casos de teste.",
          output: runResult.output,
          ...(runResult.caseResults !== undefined ? { caseResults: runResult.caseResults } : {}),
        };
      }
      const passedCount = (runResult.caseResults ?? []).filter((item) => item.passed).length;
      return {
        status: "incorrect",
        headline: `${String(passedCount)} de ${String(exercise.tests.length)} testes passaram`,
        detail: "Confira os casos abaixo para ajustar sua solução.",
        output: runResult.output,
        ...(runResult.caseResults !== undefined ? { caseResults: runResult.caseResults } : {}),
      };
    }
    default: {
      const unexpected: never = exercise;
      throw new Error(`Unsupported exercise: ${JSON.stringify(unexpected)}`);
    }
  }
}
