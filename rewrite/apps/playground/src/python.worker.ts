import { PYODIDE_INDEX_PATH, PYTHON_HARNESS_SOURCE, type PythonRunPayload } from "./pythonContract";

interface WorkerRunRequestMessage {
  type: "run";
  requestId: string;
  payload: PythonRunPayload;
}

interface PyodideInstance {
  runPython(code: string): unknown;
  globals: {
    get(name: string): unknown;
  };
}

interface PyodideModule {
  loadPyodide(options: { indexURL: string }): Promise<PyodideInstance>;
}

function isPyodideModule(value: unknown): value is PyodideModule {
  return (
    typeof value === "object" &&
    value !== null &&
    "loadPyodide" in value &&
    typeof Reflect.get(value, "loadPyodide") === "function"
  );
}

let pyodidePromise: Promise<PyodideInstance> | undefined;
let runnerCallable: ((payloadJson: string) => string) | undefined;

async function ensurePyodideReady(): Promise<(payloadJson: string) => string> {
  if (runnerCallable) {
    return runnerCallable;
  }

  pyodidePromise ??= (async () => {
    const indexURL = new URL(PYODIDE_INDEX_PATH, self.location.origin).href;
    const moduleUrl = `${indexURL}pyodide.mjs`;
    // Dynamic runtime import of the self-hosted Pyodide ESM entrypoint on the isolated playground origin
    const imported: unknown = await import(/* @vite-ignore */ moduleUrl);
    if (!isPyodideModule(imported)) {
      throw new Error("Módulo Pyodide inválido na origem isolada.");
    }
    const pyodide = await imported.loadPyodide({ indexURL });
    pyodide.runPython(PYTHON_HARNESS_SOURCE);
    return pyodide;
  })();

  const pyodide = await pyodidePromise;
  const fn = pyodide.globals.get("_cappyo_run_request");
  if (typeof fn !== "function") {
    throw new Error("Harness de avaliação Python não inicializado.");
  }
  runnerCallable = (payloadJson: string) => String(Reflect.apply(fn, undefined, [payloadJson]));
  return runnerCallable;
}

function isRunRequest(value: unknown): value is WorkerRunRequestMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as { type?: unknown }).type === "run" &&
    "requestId" in value &&
    typeof (value as { requestId?: unknown }).requestId === "string" &&
    "payload" in value &&
    typeof (value as { payload?: unknown }).payload === "object" &&
    (value as { payload?: unknown }).payload !== null
  );
}

globalThis.addEventListener("message", (event: MessageEvent<unknown>) => {
  const data = event.data;
  if (!isRunRequest(data)) {
    return;
  }

  const { requestId, payload } = data;
  const needsColdBoot = runnerCallable === undefined;
  const bootStartedAt = performance.now();

  if (needsColdBoot) {
    globalThis.postMessage({ type: "status", requestId, phase: "loading" });
  }

  void ensurePyodideReady()
    .then((runHarness) => {
      const bootDurationMs = needsColdBoot ? Math.round(performance.now() - bootStartedAt) : 0;
      globalThis.postMessage({
        type: "status",
        requestId,
        phase: "running",
        bootDurationMs,
      });

      const execStartedAt = performance.now();
      const rawJson = runHarness(JSON.stringify(payload));
      const parsed: unknown = JSON.parse(rawJson);
      const durationMs = Math.round(performance.now() - execStartedAt);

      globalThis.postMessage({
        type: "result",
        requestId,
        bootDurationMs,
        durationMs,
        result: parsed,
      });
    })
    .catch((error: unknown) => {
      globalThis.postMessage({
        type: "result",
        requestId,
        bootDurationMs: needsColdBoot ? Math.round(performance.now() - bootStartedAt) : 0,
        durationMs: 0,
        result: {
          ok: false,
          passed: false,
          output: [],
          error: error instanceof Error ? error.message : String(error),
        },
      });
    });
});
