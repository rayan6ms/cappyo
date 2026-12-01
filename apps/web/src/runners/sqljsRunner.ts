import type {
  PracticeRunner,
  RunnerRequest,
  RunnerResult,
  WorkerResultMessage,
  WorkerRunMessage,
} from "./types";

const DEFAULT_TIMEOUT_MS = 3000;

interface PendingRun {
  id: number;
  timer: ReturnType<typeof setTimeout>;
  startedAt: number;
  resolve: (result: RunnerResult) => void;
}

export function createSqlJsRunner(): PracticeRunner {
  let worker: Worker | undefined;
  let pending: PendingRun | undefined;
  let nextId = 1;

  function resetWorker(): void {
    if (worker) {
      worker.terminate();
      worker = undefined;
    }
  }

  function ensureWorker(): Worker {
    if (!worker) {
      worker = new Worker(new URL("./sqljs.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.addEventListener("message", (event: MessageEvent<WorkerResultMessage>) => {
        const current = pending;
        if (!current || event.data.id !== current.id) {
          return;
        }
        clearTimeout(current.timer);
        pending = undefined;
        current.resolve(event.data.result);
      });
      worker.addEventListener("error", (event: ErrorEvent) => {
        const current = pending;
        resetWorker();
        if (!current) {
          return;
        }
        clearTimeout(current.timer);
        pending = undefined;
        current.resolve({
          ok: false,
          passed: false,
          output: [],
          error: event.message || "Falha ao executar o ambiente SQLite.",
          durationMs: Math.round(performance.now() - current.startedAt),
        });
      });
    }
    return worker;
  }

  function stop(): void {
    const current = pending;
    if (!current) {
      return;
    }
    clearTimeout(current.timer);
    pending = undefined;
    resetWorker();
    current.resolve({
      ok: false,
      passed: false,
      output: [],
      aborted: true,
      error: "Execução interrompida pelo aprendiz.",
      durationMs: Math.round(performance.now() - current.startedAt),
    });
  }

  function run(request: RunnerRequest): Promise<RunnerResult> {
    if (pending) {
      stop();
    }
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const id = nextId;
    nextId += 1;
    const startedAt = performance.now();

    return new Promise<RunnerResult>((resolve) => {
      const timer = setTimeout(() => {
        if (pending?.id !== id) {
          return;
        }
        pending = undefined;
        resetWorker();
        resolve({
          ok: false,
          passed: false,
          output: [],
          timedOut: true,
          error:
            "Tempo limite excedido no SQLite. O banco foi reiniciado para você tentar novamente.",
          durationMs: Math.round(performance.now() - startedAt),
        });
      }, timeoutMs);

      pending = { id, timer, startedAt, resolve };
      const instance = ensureWorker();
      const message: WorkerRunMessage = {
        id,
        request: {
          ...request,
          timeoutMs,
        },
      };
      instance.postMessage(message);
    });
  }

  function dispose(): void {
    stop();
    resetWorker();
  }

  return { run, stop, dispose };
}
