import { resolveIsolatedPlaygroundOrigin } from "./playgroundOrigin";
import type { PracticeRunner, RunnerCaseResult, RunnerRequest, RunnerResult } from "./types";

const BRIDGE_READY_TIMEOUT_MS = 10_000;
const EXEC_TIMEOUT_MS = 5_000;
const STARTUP_TIMEOUT_MS = 30_000;

export type RunnerExecutionPhase = "idle" | "loading" | "running";

export interface PyodideRunnerOptions {
  onStatusChange?: (phase: RunnerExecutionPhase) => void;
}

interface PendingPyRun {
  requestId: string;
  resolve: (result: RunnerResult) => void;
  timer: ReturnType<typeof setTimeout>;
  startedAt: number;
  execTimeoutMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

interface OriginInstanceLike {
  opaque: boolean;
  isSameOrigin(other: unknown): boolean;
}

interface OriginConstructorLike {
  from(input: unknown): OriginInstanceLike;
}

function isOriginConstructor(value: unknown): value is OriginConstructorLike {
  return (
    (typeof value === "function" || (typeof value === "object" && value !== null)) &&
    "from" in value &&
    typeof Reflect.get(value, "from") === "function"
  );
}

function isMatchingOrigin(event: MessageEvent<unknown>, trustedOrigin: string): boolean {
  try {
    const rawOriginCtor: unknown = Reflect.get(globalThis, "Origin");
    if (isOriginConstructor(rawOriginCtor)) {
      let senderOrigin: OriginInstanceLike;
      try {
        senderOrigin = rawOriginCtor.from(event);
      } catch {
        senderOrigin = rawOriginCtor.from(event.origin);
      }
      const trusted = rawOriginCtor.from(trustedOrigin);
      return !senderOrigin.opaque && senderOrigin.isSameOrigin(trusted);
    }
    const candidate = new URL(event.origin);
    const trusted = new URL(trustedOrigin);
    return candidate.origin !== "null" && candidate.origin === trusted.origin;
  } catch {
    return false;
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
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

export function createPyodideRunner(options: PyodideRunnerOptions = {}): PracticeRunner {
  let iframe: HTMLIFrameElement | undefined;
  let bridgeReady = false;
  let bridgeReadyPromise: Promise<boolean> | undefined;
  let bridgeReadyResolve: ((ready: boolean) => void) | undefined;
  let pending: PendingPyRun | undefined;
  let seq = 0;
  let disposed = false;

  function clearPending(): PendingPyRun | undefined {
    const current = pending;
    if (current) {
      clearTimeout(current.timer);
      pending = undefined;
    }
    return current;
  }

  function handleMessage(event: MessageEvent<unknown>): void {
    const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
    if (!playgroundOrigin || !iframe?.contentWindow) {
      return;
    }
    if (event.source !== iframe.contentWindow || !isMatchingOrigin(event, playgroundOrigin)) {
      return;
    }
    const data = event.data;
    if (!isRecord(data)) {
      return;
    }

    if (data["type"] === "cappyo:py-bridge-ready") {
      bridgeReady = true;
      bridgeReadyResolve?.(true);
      bridgeReadyResolve = undefined;
      return;
    }

    if (data["type"] === "cappyo:py-status" && pending && data["requestId"] === pending.requestId) {
      const phase = data["phase"];
      if (phase === "loading") {
        options.onStatusChange?.("loading");
      } else if (phase === "running") {
        options.onStatusChange?.("running");
        clearTimeout(pending.timer);
        const activeRun = pending;
        activeRun.timer = setTimeout(() => {
          if (pending?.requestId !== activeRun.requestId) {
            return;
          }
          clearPending();
          iframe?.contentWindow?.postMessage(
            { type: "cappyo:py-stop", requestId: activeRun.requestId },
            playgroundOrigin,
          );
          options.onStatusChange?.("idle");
          activeRun.resolve({
            ok: false,
            passed: false,
            output: [],
            timedOut: true,
            error:
              "Tempo limite excedido ao executar o código Python. O ambiente foi reiniciado para você tentar novamente.",
            durationMs: Math.round(performance.now() - activeRun.startedAt),
          });
        }, activeRun.execTimeoutMs + 1_500);
      }
      return;
    }

    if (data["type"] === "cappyo:py-result" && pending && data["requestId"] === pending.requestId) {
      const finished = clearPending();
      if (!finished) {
        return;
      }
      options.onStatusChange?.("idle");
      const output = isStringArray(data["output"]) ? data["output"] : [];
      const caseResults = isCaseResultArray(data["caseResults"]) ? data["caseResults"] : undefined;
      const error = typeof data["error"] === "string" ? data["error"] : undefined;
      const durationMs =
        typeof data["durationMs"] === "number"
          ? data["durationMs"]
          : Math.round(performance.now() - finished.startedAt);

      finished.resolve({
        ok: data["ok"] === true,
        passed: data["passed"] === true,
        output,
        ...("value" in data ? { value: data["value"] } : {}),
        ...(caseResults !== undefined ? { caseResults } : {}),
        ...(error !== undefined ? { error } : {}),
        ...(data["timedOut"] === true ? { timedOut: true } : {}),
        ...(data["aborted"] === true ? { aborted: true } : {}),
        durationMs,
      });
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("message", handleMessage);
  }

  function ensureBridge(playgroundOrigin: string): Promise<boolean> {
    if (bridgeReady && iframe?.contentWindow) {
      return Promise.resolve(true);
    }
    if (bridgeReadyPromise) {
      return bridgeReadyPromise;
    }

    bridgeReadyPromise = new Promise<boolean>((resolveReady) => {
      const timer = setTimeout(() => {
        bridgeReadyResolve = undefined;
        bridgeReadyPromise = undefined;
        resolveReady(false);
      }, BRIDGE_READY_TIMEOUT_MS);

      bridgeReadyResolve = (ok: boolean) => {
        clearTimeout(timer);
        resolveReady(ok);
      };

      const frame = document.createElement("iframe");
      frame.src = `${playgroundOrigin}/python-bridge.html`;
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.setAttribute("aria-hidden", "true");
      frame.tabIndex = -1;
      frame.dataset["testid"] = "python-bridge-iframe";
      frame.style.display = "none";
      iframe = frame;
      document.body.appendChild(frame);
    });

    return bridgeReadyPromise;
  }

  return {
    async run(request: RunnerRequest): Promise<RunnerResult> {
      const startedAt = performance.now();
      if (disposed) {
        return {
          ok: false,
          passed: false,
          output: [],
          aborted: true,
          durationMs: 0,
        };
      }

      const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
      if (!playgroundOrigin) {
        return {
          ok: false,
          passed: false,
          output: [],
          error:
            "Origem isolada do Python não configurada. O runtime Python só executa em uma origem separada do aplicativo.",
          durationMs: Math.round(performance.now() - startedAt),
        };
      }

      options.onStatusChange?.("loading");
      const ready = await ensureBridge(playgroundOrigin);
      if (!ready || !iframe?.contentWindow) {
        options.onStatusChange?.("idle");
        return {
          ok: false,
          passed: false,
          output: [],
          timedOut: true,
          error:
            "A origem isolada do Python não respondeu a tempo. Verifique se o servidor da prévia está ativo e tente novamente.",
          durationMs: Math.round(performance.now() - startedAt),
        };
      }

      if (pending) {
        const previous = clearPending();
        if (previous) {
          iframe.contentWindow.postMessage(
            { type: "cappyo:py-stop", requestId: previous.requestId },
            playgroundOrigin,
          );
          previous.resolve({
            ok: false,
            passed: false,
            output: [],
            aborted: true,
            error: "Execução substituída por uma nova tentativa.",
            durationMs: Math.round(performance.now() - previous.startedAt),
          });
        }
      }

      seq += 1;
      const requestId = `py-${String(seq)}`;
      const execTimeoutMs = request.timeoutMs ?? EXEC_TIMEOUT_MS;

      return new Promise<RunnerResult>((resolve) => {
        const timer = setTimeout(() => {
          if (pending?.requestId !== requestId) {
            return;
          }
          clearPending();
          iframe?.contentWindow?.postMessage(
            { type: "cappyo:py-stop", requestId },
            playgroundOrigin,
          );
          options.onStatusChange?.("idle");
          resolve({
            ok: false,
            passed: false,
            output: [],
            timedOut: true,
            error: "Tempo limite excedido ao inicializar ou executar o Python. Tente novamente.",
            durationMs: Math.round(performance.now() - startedAt),
          });
        }, STARTUP_TIMEOUT_MS + 2_000);

        pending = {
          requestId,
          resolve,
          timer,
          startedAt,
          execTimeoutMs,
        };

        iframe?.contentWindow?.postMessage(
          {
            type: "cappyo:py-run",
            requestId,
            timeoutMs: execTimeoutMs,
            startupTimeoutMs: STARTUP_TIMEOUT_MS,
            payload: {
              kind: request.kind,
              code: request.code,
              ...(request.expected !== undefined ? { expected: request.expected } : {}),
              ...(request.functionName !== undefined ? { functionName: request.functionName } : {}),
              ...(request.tests !== undefined ? { tests: request.tests } : {}),
            },
          },
          playgroundOrigin,
        );
      });
    },

    stop(): void {
      const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
      const current = clearPending();
      if (playgroundOrigin && iframe?.contentWindow) {
        iframe.contentWindow.postMessage(
          { type: "cappyo:py-stop", ...(current ? { requestId: current.requestId } : {}) },
          playgroundOrigin,
        );
      }
      options.onStatusChange?.("idle");
      if (current) {
        current.resolve({
          ok: false,
          passed: false,
          output: [],
          aborted: true,
          error: "Execução interrompida pelo usuário.",
          durationMs: Math.round(performance.now() - current.startedAt),
        });
      }
    },

    dispose(): void {
      disposed = true;
      const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
      const current = clearPending();
      if (playgroundOrigin && iframe?.contentWindow) {
        iframe.contentWindow.postMessage({ type: "cappyo:py-stop" }, playgroundOrigin);
      }
      if (current) {
        current.resolve({
          ok: false,
          passed: false,
          output: [],
          aborted: true,
          durationMs: 0,
        });
      }
      options.onStatusChange?.("idle");
      if (typeof window !== "undefined") {
        window.removeEventListener("message", handleMessage);
      }
      if (iframe) {
        iframe.remove();
        iframe = undefined;
      }
      bridgeReady = false;
      bridgeReadyPromise = undefined;
      bridgeReadyResolve = undefined;
    },
  };
}
