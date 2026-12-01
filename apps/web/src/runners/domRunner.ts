import type { DomCheckSpec } from "@cappyo/content-build/types";
import { resolveIsolatedPlaygroundOrigin } from "./playgroundOrigin";
import type { PracticeRunner, RunnerCaseResult, RunnerRequest, RunnerResult } from "./types";

const RUN_TIMEOUT_MS = 5000;
const CSS_RUN_TIMEOUT_MS = 10000;

export interface CssPreviewPreferences {
  colorScheme: "light" | "dark";
  reducedMotion: "no-preference" | "reduce";
  previewWidth?: number;
}

export interface DomPlaygroundHost {
  getIframe(): HTMLIFrameElement | undefined;
  isReady(): boolean;
  waitUntilReady(timeoutMs: number): Promise<boolean>;
  getCssPreviewPreferences?: () => CssPreviewPreferences;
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
    if (
      !isRecord(data) ||
      (data["type"] !== "cappyo:html-result" && data["type"] !== "cappyo:css-result")
    ) {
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
    const errorMessage = typeof data["error"] === "string" ? data["error"] : undefined;

    current.resolve({
      ok: data["ok"] !== false,
      passed,
      output: [],
      caseResults,
      ...(errorMessage !== undefined ? { error: errorMessage } : {}),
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

      const isCssRun =
        request.cssScenarios !== undefined &&
        request.cssScenarios.length > 0 &&
        request.cssFixture !== undefined;
      seq += 1;
      const requestId = `${isCssRun ? "css" : "dom"}-${String(seq)}`;
      const timeoutMs = request.timeoutMs ?? (isCssRun ? CSS_RUN_TIMEOUT_MS : RUN_TIMEOUT_MS);

      return new Promise<RunnerResult>((resolve) => {
        const timer = setTimeout(() => {
          if (pending?.id === requestId) {
            clearPending();
            resolve({
              ok: false,
              passed: false,
              output: [],
              timedOut: true,
              error: isCssRun
                ? "Tempo limite excedido ao verificar o CSS na prévia isolada."
                : "Tempo limite excedido ao verificar o HTML na prévia isolada.",
              durationMs: Math.round(performance.now() - startedAt),
            });
          }
        }, timeoutMs);

        pending = { id: requestId, handle: { resolve, timer, startedAt } };

        if (isCssRun && request.cssFixture && request.cssScenarios) {
          const prefs = host.getCssPreviewPreferences?.() ?? {
            colorScheme: "light",
            reducedMotion: "no-preference",
          };
          iframe.contentWindow?.postMessage(
            {
              type: "cappyo:css-run",
              requestId,
              courseId,
              fixture: request.cssFixture,
              css: request.code,
              scenarios: request.cssScenarios,
              colorScheme: prefs.colorScheme,
              reducedMotion: prefs.reducedMotion,
              ...(prefs.previewWidth !== undefined ? { previewWidth: prefs.previewWidth } : {}),
            },
            playgroundOrigin,
          );
          return;
        }

        const checks: DomCheckSpec[] = request.domChecks ?? [];
        const parseMode = request.parseMode ?? "fragment";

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
