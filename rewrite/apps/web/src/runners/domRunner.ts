import type { DomCheckSpec } from "@cappyo/content-build/types";
import { resolveIsolatedPlaygroundOrigin } from "./playgroundOrigin";
import type { PracticeRunner, RunnerCaseResult, RunnerRequest, RunnerResult } from "./types";

const RUN_TIMEOUT_MS = 5000;

export interface DomPlaygroundHost {
  getIframe(): HTMLIFrameElement | undefined;
  isReady(): boolean;
  waitUntilReady(timeoutMs: number): Promise<boolean>;
}

interface PendingDomRun {
  resolve: (result: RunnerResult) => void;
  timer: ReturnType<typeof setTimeout>;
  startedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCaseResultArray(value: unknown): value is RunnerCaseResult[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isRecord(item) && typeof item["label"] === "string" && typeof item["passed"] === "boolean",
    )
  );
}

export function createDomRunner(courseId: string, host: DomPlaygroundHost): PracticeRunner {
  let pending: { id: string; handle: PendingDomRun } | undefined;
  let seq = 0;

  function clearPending(): void {
    if (pending) {
      clearTimeout(pending.handle.timer);
      pending = undefined;
    }
  }

  function handleMessage(event: MessageEvent<unknown>): void {
    const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
    const iframe = host.getIframe();
    if (!playgroundOrigin || !iframe) {
      return;
    }
    if (event.origin !== playgroundOrigin || event.source !== iframe.contentWindow) {
      return;
    }
    const data = event.data;
    if (!isRecord(data) || data["type"] !== "cappyo:html-result") {
      return;
    }
    if (!pending || data["requestId"] !== pending.id) {
      return;
    }
    const current = pending.handle;
    clearPending();

    const caseResults = isCaseResultArray(data["caseResults"]) ? data["caseResults"] : [];
    const passed = data["passed"] === true;
    const durationMs =
      typeof data["durationMs"] === "number"
        ? data["durationMs"]
        : Math.round(performance.now() - current.startedAt);

    current.resolve({
      ok: data["ok"] !== false,
      passed,
      output: [],
      caseResults,
      durationMs,
    });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("message", handleMessage);
  }

  return {
    async run(request: RunnerRequest): Promise<RunnerResult> {
      const startedAt = performance.now();
      const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
      if (!playgroundOrigin) {
        return {
          ok: false,
          passed: false,
          output: [],
          error:
            "Origem isolada de prévia não configurada. A prévia HTML só executa em uma origem separada do aplicativo.",
          durationMs: Math.round(performance.now() - startedAt),
        };
      }

      const ready = host.isReady() || (await host.waitUntilReady(RUN_TIMEOUT_MS));
      const iframe = host.getIframe();
      if (!ready || !iframe?.contentWindow) {
        return {
          ok: false,
          passed: false,
          output: [],
          timedOut: true,
          error:
            "A prévia isolada não respondeu a tempo. Verifique se o servidor da prévia está ativo e tente novamente.",
          durationMs: Math.round(performance.now() - startedAt),
        };
      }

      if (pending) {
        const previous = pending.handle;
        clearPending();
        previous.resolve({
          ok: false,
          passed: false,
          output: [],
          aborted: true,
          error: "Execução substituída por uma nova verificação.",
          durationMs: Math.round(performance.now() - previous.startedAt),
        });
      }

      const checks: DomCheckSpec[] = request.domChecks ?? [];
      const parseMode = request.parseMode ?? "fragment";
      seq += 1;
      const requestId = `dom-${String(seq)}`;

      return new Promise<RunnerResult>((resolve) => {
        const timer = setTimeout(() => {
          if (pending?.id === requestId) {
            clearPending();
            resolve({
              ok: false,
              passed: false,
              output: [],
              timedOut: true,
              error: "Tempo limite excedido ao verificar o HTML na prévia isolada.",
              durationMs: Math.round(performance.now() - startedAt),
            });
          }
        }, request.timeoutMs ?? RUN_TIMEOUT_MS);

        pending = { id: requestId, handle: { resolve, timer, startedAt } };

        iframe.contentWindow?.postMessage(
          {
            type: "cappyo:html-run",
            requestId,
            courseId,
            parseMode,
            html: request.code,
            checks,
          },
          playgroundOrigin,
        );
      });
    },

    stop(): void {
      if (!pending) {
        return;
      }
      const current = pending.handle;
      clearPending();
      current.resolve({
        ok: false,
        passed: false,
        output: [],
        aborted: true,
        error: "Verificação interrompida pelo usuário.",
        durationMs: Math.round(performance.now() - current.startedAt),
      });
    },

    dispose(): void {
      if (pending) {
        const current = pending.handle;
        clearPending();
        current.resolve({
          ok: false,
          passed: false,
          output: [],
          aborted: true,
          durationMs: 0,
        });
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("message", handleMessage);
      }
    },
  };
}
