import type { PythonRunPayload } from "./pythonContract";

interface PyRunMessage {
  type: "cappyo:py-run";
  requestId: string;
  payload: PythonRunPayload;
  timeoutMs?: number;
  startupTimeoutMs?: number;
}

interface PyStopMessage {
  type: "cappyo:py-stop";
  requestId?: string;
}

const DEFAULT_EXEC_TIMEOUT_MS = 5_000;
const DEFAULT_STARTUP_TIMEOUT_MS = 30_000;

interface PendingRun {
  requestId: string;
  replyOrigin: string;
  startedAt: number;
  execTimeoutMs: number;
  timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | undefined;
let pending: PendingRun | undefined;
let trustedParentOrigin: string | undefined;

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

/**
 * Validates that a MessageEvent comes from a non-opaque tuple origin distinct from
 * the isolated playground's own origin (following the `validate-origins` guidance).
 */
function parseDistinctTupleOrigin(event: MessageEvent<unknown>): string | undefined {
  try {
    const rawOriginCtor: unknown = Reflect.get(globalThis, "Origin");
    if (isOriginConstructor(rawOriginCtor)) {
      let senderOrigin: OriginInstanceLike;
      try {
        senderOrigin = rawOriginCtor.from(event);
      } catch {
        senderOrigin = rawOriginCtor.from(event.origin);
      }
      const selfOrigin = rawOriginCtor.from(self);
      if (senderOrigin.opaque || senderOrigin.isSameOrigin(selfOrigin)) {
        return undefined;
      }
      return new URL(event.origin).origin;
    }
    const candidate = new URL(event.origin);
    if (candidate.origin === "null" || candidate.origin === window.location.origin) {
      return undefined;
    }
    return candidate.origin;
  } catch {
    return undefined;
  }
}

function isPyRunMessage(value: unknown): value is PyRunMessage {
  return (
    isRecord(value) &&
    value["type"] === "cappyo:py-run" &&
    typeof value["requestId"] === "string" &&
    isRecord(value["payload"]) &&
    typeof value["payload"]["code"] === "string"
  );
}

function isPyStopMessage(value: unknown): value is PyStopMessage {
  return isRecord(value) && value["type"] === "cappyo:py-stop";
}

function terminateWorker(): void {
  if (worker) {
    worker.terminate();
    worker = undefined;
  }
}

function clearPending(): PendingRun | undefined {
  const current = pending;
  if (current) {
    clearTimeout(current.timer);
    pending = undefined;
  }
  return current;
}

function postResult(replyOrigin: string, requestId: string, body: Record<string, unknown>): void {
  window.parent.postMessage(
    {
      type: "cappyo:py-result",
      requestId,
      ...body,
    },
    replyOrigin,
  );
}

function ensureWorker(): Worker {
  if (worker) {
    return worker;
  }
  const nextWorker = new Worker("/python.worker.js", { type: "module" });
  nextWorker.addEventListener("message", (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (!isRecord(data) || !pending || data["requestId"] !== pending.requestId) {
      return;
    }

    if (data["type"] === "status") {
      const phase = data["phase"];
      if (phase === "running") {
        // Pyodide finished booting; switch timer from startup budget to execution timeout budget
        clearTimeout(pending.timer);
        const currentRun = pending;
        currentRun.timer = setTimeout(() => {
          if (pending?.requestId !== currentRun.requestId) {
            return;
          }
          clearPending();
          terminateWorker();
          postResult(currentRun.replyOrigin, currentRun.requestId, {
            ok: false,
            passed: false,
            timedOut: true,
            output: [],
            error:
              "Tempo limite excedido ao executar o código Python. O ambiente foi reiniciado para você tentar novamente.",
            durationMs: Math.round(performance.now() - currentRun.startedAt),
          });
        }, currentRun.execTimeoutMs);
      }

      window.parent.postMessage(
        {
          type: "cappyo:py-status",
          requestId: pending.requestId,
          phase,
          ...(typeof data["bootDurationMs"] === "number"
            ? { bootDurationMs: data["bootDurationMs"] }
            : {}),
        },
        pending.replyOrigin,
      );
      return;
    }

    if (data["type"] === "result") {
      const finished = clearPending();
      if (!finished) {
        return;
      }
      const rawResult = isRecord(data["result"]) ? data["result"] : {};
      postResult(finished.replyOrigin, finished.requestId, {
        ...rawResult,
        durationMs:
          typeof data["durationMs"] === "number"
            ? data["durationMs"]
            : Math.round(performance.now() - finished.startedAt),
        ...(typeof data["bootDurationMs"] === "number"
          ? { bootDurationMs: data["bootDurationMs"] }
          : {}),
      });
    }
  });

  nextWorker.addEventListener("error", (err) => {
    const failed = clearPending();
    terminateWorker();
    if (failed) {
      postResult(failed.replyOrigin, failed.requestId, {
        ok: false,
        passed: false,
        output: [],
        error: err.message || "Falha interna no Worker Python.",
        durationMs: Math.round(performance.now() - failed.startedAt),
      });
    }
  });

  worker = nextWorker;
  return nextWorker;
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== window.parent) {
    return;
  }
  const senderOrigin = parseDistinctTupleOrigin(event);
  if (!senderOrigin) {
    return;
  }
  if (trustedParentOrigin && senderOrigin !== trustedParentOrigin) {
    return;
  }
  trustedParentOrigin ??= senderOrigin;

  const data = event.data;

  if (isPyStopMessage(data)) {
    const aborted = clearPending();
    terminateWorker();
    if (aborted) {
      postResult(aborted.replyOrigin, aborted.requestId, {
        ok: false,
        passed: false,
        aborted: true,
        output: [],
        error: "Execução interrompida pelo usuário.",
        durationMs: Math.round(performance.now() - aborted.startedAt),
      });
    }
    return;
  }

  if (isPyRunMessage(data)) {
    if (pending) {
      const replaced = clearPending();
      terminateWorker();
      if (replaced) {
        postResult(replaced.replyOrigin, replaced.requestId, {
          ok: false,
          passed: false,
          aborted: true,
          output: [],
          error: "Execução substituída por uma nova tentativa.",
          durationMs: Math.round(performance.now() - replaced.startedAt),
        });
      }
    }

    const startedAt = performance.now();
    const execTimeoutMs = data.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS;
    const initialBudgetMs = worker
      ? execTimeoutMs
      : (data.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS);
    const requestId = data.requestId;

    const timer = setTimeout(() => {
      if (pending?.requestId !== requestId) {
        return;
      }
      clearPending();
      terminateWorker();
      postResult(senderOrigin, requestId, {
        ok: false,
        passed: false,
        timedOut: true,
        output: [],
        error:
          "Tempo limite excedido ao executar o código Python. O ambiente foi reiniciado para você tentar novamente.",
        durationMs: Math.round(performance.now() - startedAt),
      });
    }, initialBudgetMs);

    pending = {
      requestId,
      replyOrigin: senderOrigin,
      startedAt,
      execTimeoutMs,
      timer,
    };

    const workerPayload = { type: "run", requestId, payload: data.payload };
    const instance = ensureWorker();
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker.postMessage has no targetOrigin argument
    instance.postMessage(workerPayload);
  }
});

if (window.parent && window.parent !== window) {
  window.parent.postMessage({ type: "cappyo:py-bridge-ready" }, "*");
}
