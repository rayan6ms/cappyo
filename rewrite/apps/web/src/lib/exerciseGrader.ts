import type { PublicExercise } from "@cappyo/content-build/types";
import type { PracticeRunner, RunnerCaseResult, RunnerTableResult } from "../runners/types";

export interface ExerciseFeedback {
  status: "correct" | "incorrect" | "error" | "timeout" | "aborted";
  headline: string;
  detail: string;
  output?: string[];
  actualValue?: unknown;
  table?: RunnerTableResult;
  caseResults?: RunnerCaseResult[];
}

function normalizeShortText(value: string, caseSensitive: boolean): string {
  const collapsed = value.trim().replace(/\s+/g, " ");
  return caseSensitive ? collapsed : collapsed.toUpperCase();
}

export async function evaluatePracticeExercise(
  exercise: PublicExercise,
  rawAnswer: string,
  runner: PracticeRunner,
  fixtures: Record<string, string> = {},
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
      const accepted = exercise.practiceCheck?.acceptedAnswers ?? [];
      const trimmed = rawAnswer.trim();
      if (!trimmed) {
        return {
          status: "incorrect",
          headline: "Preencha a lacuna",
          detail: "Digite sua resposta antes de verificar.",
        };
      }
      const normalizedUser = normalizeShortText(trimmed, caseSensitive);
      const validSet = new Set([
        normalizeShortText(expected, caseSensitive),
        ...accepted.map((item) => normalizeShortText(item, caseSensitive)),
      ]);
      if (validSet.has(normalizedUser)) {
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
      const sqlCheck = exercise.practiceCheck?.sqlCheck;
      const domChecks = exercise.practiceCheck?.domChecks;
      const cssScenarios = exercise.practiceCheck?.cssScenarios;
      const runResult = await runner.run({
        kind: "code-completion",
        code: assembled,
        ...(exercise.async !== undefined ? { async: exercise.async } : {}),
        ...(exercise.parseMode !== undefined ? { parseMode: exercise.parseMode } : {}),
        ...(exercise.practiceCheck?.expected !== undefined
          ? { expected: exercise.practiceCheck.expected }
          : {}),
        ...(sqlCheck !== undefined ? { sqlCheck } : {}),
        ...(domChecks !== undefined ? { domChecks } : {}),
        ...(exercise.cssFixture !== undefined ? { cssFixture: exercise.cssFixture } : {}),
        ...(cssScenarios !== undefined ? { cssScenarios } : {}),
        ...(exercise.workedSolution?.code !== undefined
          ? { solutionCode: exercise.workedSolution.code }
          : {}),
        fixtures,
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
          headline: cssScenarios
            ? "Estilos verificados com sucesso!"
            : domChecks
              ? "Marcação verificada com sucesso!"
              : "Código executado com sucesso!",
          detail:
            exercise.workedSolution?.explanation ??
            `O trecho avaliou para ${JSON.stringify(exercise.practiceCheck?.expected)}.`,
          output: runResult.output,
          actualValue: runResult.value,
          ...(runResult.table !== undefined ? { table: runResult.table } : {}),
          ...(runResult.caseResults !== undefined ? { caseResults: runResult.caseResults } : {}),
        };
      }
      return {
        status: "incorrect",
        headline: "Resultado diferente do esperado",
        detail:
          runResult.error ??
          (cssScenarios
            ? "Confira as verificações de estilo e layout abaixo e ajuste a lacuna."
            : domChecks
              ? "Confira as verificações de estrutura abaixo e ajuste a lacuna."
              : `Esperado: ${JSON.stringify(exercise.practiceCheck?.expected)}. Obtido: ${JSON.stringify(runResult.value)}.`),
        output: runResult.output,
        actualValue: runResult.value,
        ...(runResult.table !== undefined ? { table: runResult.table } : {}),
        ...(runResult.caseResults !== undefined ? { caseResults: runResult.caseResults } : {}),
      };
    }

    case "code-writing": {
      if (!rawAnswer.trim()) {
        return {
          status: "incorrect",
          headline: "Escreva sua solução",
          detail: "Implemente o código no editor antes de executar.",
        };
      }
      const runResult = await runner.run({
        kind: "code-writing",
        code: rawAnswer,
        ...(exercise.functionName !== undefined ? { functionName: exercise.functionName } : {}),
        ...(exercise.async !== undefined ? { async: exercise.async } : {}),
        ...(exercise.parseMode !== undefined ? { parseMode: exercise.parseMode } : {}),
        ...(exercise.tests !== undefined ? { tests: exercise.tests } : {}),
        ...(exercise.sqlCheck !== undefined ? { sqlCheck: exercise.sqlCheck } : {}),
        ...(exercise.domChecks !== undefined ? { domChecks: exercise.domChecks } : {}),
        ...(exercise.cssFixture !== undefined ? { cssFixture: exercise.cssFixture } : {}),
        ...(exercise.cssScenarios !== undefined ? { cssScenarios: exercise.cssScenarios } : {}),
        ...(exercise.workedSolution?.code !== undefined
          ? { solutionCode: exercise.workedSolution.code }
          : {}),
        fixtures,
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
            "A execução foi interrompida por limite de tempo e o ambiente foi reiniciado.",
          output: runResult.output,
        };
      }
      if (!runResult.ok) {
        return {
          status: "error",
          headline: exercise.sqlCheck
            ? "Erro ao executar a consulta SQL"
            : "Erro ao executar sua função",
          detail: runResult.error ?? "Verifique a sintaxe e tente novamente.",
          output: runResult.output,
        };
      }
      if (runResult.passed) {
        return {
          status: "correct",
          headline: exercise.sqlCheck
            ? "Consulta validada com sucesso!"
            : exercise.cssScenarios
              ? "Estilos CSS validados com sucesso!"
              : exercise.domChecks
                ? "Estrutura HTML validada com sucesso!"
                : "Todos os testes passaram!",
          detail:
            exercise.workedSolution?.explanation ?? "Sua solução atendeu todos os requisitos.",
          output: runResult.output,
          ...(runResult.table !== undefined ? { table: runResult.table } : {}),
          ...(runResult.caseResults !== undefined ? { caseResults: runResult.caseResults } : {}),
        };
      }

      if (exercise.sqlCheck) {
        return {
          status: "incorrect",
          headline: "Resultado diferente do esperado",
          detail:
            runResult.error ??
            "Sua consulta rodou, mas não retornou as colunas e linhas esperadas.",
          output: runResult.output,
          ...(runResult.table !== undefined ? { table: runResult.table } : {}),
        };
      }

      const cssCheckCount = exercise.cssScenarios
        ? exercise.cssScenarios.reduce((sum, s) => sum + s.checks.length, 0)
        : undefined;
      const totalTests = cssCheckCount ?? exercise.domChecks?.length ?? exercise.tests?.length ?? 0;
      const passedCount = (runResult.caseResults ?? []).filter((item) => item.passed).length;
      return {
        status: "incorrect",
        headline:
          exercise.domChecks || exercise.cssScenarios
            ? `${String(passedCount)} de ${String(totalTests)} verificações passaram`
            : `${String(passedCount)} de ${String(totalTests)} testes passaram`,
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
