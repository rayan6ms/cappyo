import type { DomPlaygroundHost } from "./domRunner";
import type { RunnerExecutionPhase } from "./pyodideRunner";
import type { PracticeRunner, RunnerRequest, RunnerResult } from "./types";

export interface PracticeRunnerContext {
  courseId?: string;
  domHost?: DomPlaygroundHost;
  onStatusChange?: (phase: RunnerExecutionPhase) => void;
}

export function createPracticeRunner(
  runnerId: string,
  context: PracticeRunnerContext = {},
): PracticeRunner {
  let activeRunner: PracticeRunner | undefined;
  let disposed = false;

  async function ensureRunner(): Promise<PracticeRunner> {
    if (activeRunner) {
      return activeRunner;
    }
    if (runnerId === "sqljs") {
      const mod = await import("./sqljsRunner");
      activeRunner = mod.createSqlJsRunner();
      return activeRunner;
    }
    if (runnerId === "quickjs") {
      const mod = await import("./quickjsRunner");
      activeRunner = mod.createQuickJSRunner();
      return activeRunner;
    }
    if (runnerId === "dom" || runnerId === "css-dom") {
      if (!context.domHost) {
        throw new Error("Prévia isolada indisponível para este exercício.");
      }
      const mod = await import("./domRunner");
      activeRunner = mod.createDomRunner(context.courseId ?? "html", context.domHost);
      return activeRunner;
    }
    if (runnerId === "pyodide") {
      const mod = await import("./pyodideRunner");
      activeRunner = mod.createPyodideRunner(
        context.onStatusChange !== undefined ? { onStatusChange: context.onStatusChange } : {},
      );
      return activeRunner;
    }
    throw new Error(`Ambiente de execução "${runnerId}" não suportado.`);
  }

  return {
    async run(request: RunnerRequest): Promise<RunnerResult> {
      if (disposed) {
        return {
          ok: false,
          passed: false,
          output: [],
          aborted: true,
          durationMs: 0,
        };
      }
      const runner = await ensureRunner();
      return runner.run(request);
    },
    stop(): void {
      activeRunner?.stop();
    },
    dispose(): void {
      disposed = true;
      activeRunner?.dispose();
      activeRunner = undefined;
    },
  };
}
