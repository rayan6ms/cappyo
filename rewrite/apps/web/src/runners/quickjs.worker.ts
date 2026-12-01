import type { PublicCodeTestCase } from "@cappyo/content-build/types";
import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import wasmUrl from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  shouldInterruptAfterDeadline,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";
import type {
  RunnerCaseResult,
  RunnerRequest,
  RunnerResult,
  WorkerResultMessage,
  WorkerRunMessage,
} from "./types";

const MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
const MAX_STACK_BYTES = 512 * 1024;
const MAX_OUTPUT_LINES = 50;
const MAX_OUTPUT_CHARS = 4096;
const DEFAULT_TIMEOUT_MS = 2000;

let modulePromise: Promise<QuickJSWASMModule> | undefined;

function getQuickJSModule(): Promise<QuickJSWASMModule> {
  modulePromise ??= newQuickJSWASMModuleFromVariant(
    newVariant(RELEASE_SYNC, {
      wasmLocation: wasmUrl,
    }),
  );
  return modulePromise;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  const recordA = Object.fromEntries(Object.entries(a));
  const recordB = Object.fromEntries(Object.entries(b));
  return keysA.every((key) => key in recordB && deepEqual(recordA[key], recordB[key]));
}

function formatError(raw: unknown): string {
  if (typeof raw === "string") {
    return raw;
  }
  if (raw && typeof raw === "object") {
    const entries = Object.fromEntries(Object.entries(raw));
    const name = typeof entries["name"] === "string" ? entries["name"] : "Error";
    const message =
      typeof entries["message"] === "string" ? entries["message"] : JSON.stringify(raw);
    return `${name}: ${message}`;
  }
  return String(raw);
}

function isInterruptedError(message: string): boolean {
  return /interrupted/i.test(message);
}

function buildWritingHarness(
  userCode: string,
  functionName: string,
  tests: PublicCodeTestCase[],
  isAsync: boolean,
): string {
  const serializedTests = JSON.stringify(tests);
  const asyncPrefix = isAsync ? "await " : "";
  return `
${userCode}

;(${isAsync ? "async " : ""}function __cappyoRunTests() {
  if (typeof ${functionName} !== "function") {
    return {
      ok: false,
      error: "Função '${functionName}' não encontrada. Mantenha o nome exato da função."
    };
  }
  const tests = ${serializedTests};
  const results = [];
  for (const tc of tests) {
    const rawArgs = JSON.parse(JSON.stringify(tc.args));
    const beforeSnapshot = tc.preserveInput ? JSON.stringify(rawArgs) : null;
    try {
      const actual = ${asyncPrefix}${functionName}(...rawArgs);
      const afterSnapshot = tc.preserveInput ? JSON.stringify(rawArgs) : null;
      const mutated = tc.preserveInput ? beforeSnapshot !== afterSnapshot : false;
      const reusedRef = tc.returnsNewReference
        ? rawArgs.some((arg) => arg !== null && typeof arg === "object" && arg === actual)
        : false;
      results.push({
        label: tc.label,
        threw: false,
        actual,
        mutated,
        reusedRef
      });
    } catch (err) {
      results.push({
        label: tc.label,
        threw: true,
        errorName: err && typeof err === "object" && "name" in err ? String(err.name) : "Error",
        errorMessage: err && typeof err === "object" && "message" in err ? String(err.message) : String(err)
      });
    }
  }
  return { ok: true, results };
})();
`;
}

function parseHarnessOutput(
  dumped: unknown,
  tests: PublicCodeTestCase[],
): { ok: boolean; error?: string; caseResults?: RunnerCaseResult[] } {
  if (!dumped || typeof dumped !== "object") {
    return { ok: false, error: "Resposta inválida do ambiente de execução." };
  }
  const record = Object.fromEntries(Object.entries(dumped));
  if (record["ok"] !== true) {
    return {
      ok: false,
      error: typeof record["error"] === "string" ? record["error"] : "Falha ao executar os testes.",
    };
  }
  const rawResults = Array.isArray(record["results"]) ? record["results"] : [];
  const caseResults: RunnerCaseResult[] = tests.map((tc, index) => {
    const entry = rawResults[index];
    const row = entry && typeof entry === "object" ? Object.fromEntries(Object.entries(entry)) : {};
    const threw = row["threw"] === true;

    if (tc.expectedError !== undefined) {
      const errorName = typeof row["errorName"] === "string" ? row["errorName"] : undefined;
      const passed = threw && errorName === tc.expectedError;
      return {
        label: tc.label,
        passed,
        expectedError: tc.expectedError,
        ...(threw
          ? {
              actual: errorName,
              ...(passed
                ? {}
                : {
                    error: `Esperava ${tc.expectedError}, recebeu ${errorName ?? "erro desconhecido"}.`,
                  }),
            }
          : {
              actual: row["actual"],
              error: `Esperava lançar ${tc.expectedError}, mas retornou ${JSON.stringify(row["actual"])}.`,
            }),
      };
    }

    if (threw) {
      const errorName = typeof row["errorName"] === "string" ? row["errorName"] : "Error";
      const errorMessage = typeof row["errorMessage"] === "string" ? row["errorMessage"] : "";
      return {
        label: tc.label,
        passed: false,
        expected: tc.expected,
        error: `${errorName}: ${errorMessage}`,
      };
    }

    if (row["mutated"] === true) {
      return {
        label: tc.label,
        passed: false,
        actual: row["actual"],
        expected: tc.expected,
        error: "A função alterou os dados de entrada em vez de preservá-los.",
      };
    }

    if (row["reusedRef"] === true) {
      return {
        label: tc.label,
        passed: false,
        actual: row["actual"],
        expected: tc.expected,
        error:
          "A função deve retornar uma nova referência, sem devolver o objeto ou array recebido.",
      };
    }

    const actual = row["actual"];
    const passed = deepEqual(actual, tc.expected);
    return {
      label: tc.label,
      passed,
      actual,
      expected: tc.expected,
    };
  });

  return { ok: true, caseResults };
}

async function executeRequest(request: RunnerRequest): Promise<RunnerResult> {
  const startedAt = performance.now();
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const output: string[] = [];
  let totalOutputChars = 0;

  const quickjs = await getQuickJSModule();
  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);
  runtime.setMaxStackSize(MAX_STACK_BYTES);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + timeoutMs));

  const vm = runtime.newContext();
  try {
    const consoleHandle = vm.newObject();
    const logFn = vm.newFunction("log", (...args) => {
      if (output.length >= MAX_OUTPUT_LINES) {
        return;
      }
      const line = args
        .map((arg) => {
          const val: unknown = vm.dump(arg);
          return typeof val === "string" ? val : JSON.stringify(val);
        })
        .join(" ");
      const remaining = MAX_OUTPUT_CHARS - totalOutputChars;
      if (remaining <= 0) {
        return;
      }
      const clipped = line.slice(0, remaining);
      totalOutputChars += clipped.length;
      output.push(clipped);
    });
    vm.setProp(consoleHandle, "log", logFn);
    vm.setProp(vm.global, "console", consoleHandle);
    logFn.dispose();
    consoleHandle.dispose();

    const codeToRun =
      request.kind === "code-writing" && request.functionName && request.tests
        ? buildWritingHarness(
            request.code,
            request.functionName,
            request.tests,
            request.async === true,
          )
        : request.code;

    const evalResult = vm.evalCode(codeToRun, "exercise.js");
    if (evalResult.error) {
      const dumpedError: unknown = vm.dump(evalResult.error);
      evalResult.error.dispose();
      const message = formatError(dumpedError);
      const timedOut = isInterruptedError(message);
      return {
        ok: false,
        passed: false,
        output,
        error: timedOut
          ? "Tempo limite excedido. Verifique laços infinitos e tente novamente."
          : message,
        timedOut,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    let finalHandle = evalResult.value;
    if (request.async === true) {
      const pending = runtime.executePendingJobs();
      if (pending.error) {
        const dumpedPendingError: unknown = vm.dump(pending.error);
        pending.error.dispose();
        finalHandle.dispose();
        const message = formatError(dumpedPendingError);
        const timedOut = isInterruptedError(message);
        return {
          ok: false,
          passed: false,
          output,
          error: timedOut
            ? "Tempo limite excedido. Verifique laços infinitos e tente novamente."
            : message,
          timedOut,
          durationMs: Math.round(performance.now() - startedAt),
        };
      }
      const promiseState = vm.getPromiseState(finalHandle);
      if (promiseState.type === "fulfilled") {
        finalHandle.dispose();
        finalHandle = promiseState.value;
      } else if (promiseState.type === "rejected") {
        const dumpedReject: unknown = vm.dump(promiseState.error);
        promiseState.error.dispose();
        finalHandle.dispose();
        return {
          ok: false,
          passed: false,
          output,
          error: formatError(dumpedReject),
          durationMs: Math.round(performance.now() - startedAt),
        };
      } else if (promiseState.type === "pending") {
        finalHandle.dispose();
        return {
          ok: false,
          passed: false,
          output,
          error: "A Promise não foi resolvida dentro do tempo limite.",
          timedOut: true,
          durationMs: Math.round(performance.now() - startedAt),
        };
      }
    }

    const dumped: unknown = vm.dump(finalHandle);
    finalHandle.dispose();

    if (request.kind === "code-completion") {
      const passed = deepEqual(dumped, request.expected);
      return {
        ok: true,
        passed,
        output,
        value: dumped,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    const parsed = parseHarnessOutput(dumped, request.tests ?? []);
    if (!parsed.ok) {
      return {
        ok: false,
        passed: false,
        output,
        ...(parsed.error !== undefined ? { error: parsed.error } : {}),
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    const caseResults = parsed.caseResults ?? [];
    const passed = caseResults.length > 0 && caseResults.every((item) => item.passed);
    return {
      ok: true,
      passed,
      output,
      caseResults,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

globalThis.addEventListener("message", (event: MessageEvent<WorkerRunMessage>) => {
  const { id, request } = event.data;
  void executeRequest(request)
    .then((result) => {
      const message: WorkerResultMessage = { id, result };
      globalThis.postMessage(message);
    })
    .catch((error: unknown) => {
      const message: WorkerResultMessage = {
        id,
        result: {
          ok: false,
          passed: false,
          output: [],
          error: error instanceof Error ? error.message : String(error),
          durationMs: 0,
        },
      };
      globalThis.postMessage(message);
    });
});
