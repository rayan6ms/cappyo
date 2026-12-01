import type { PracticeRunner, RunnerRequest, RunnerResult } from "./types";

export function createPracticeRunner(runnerId: string): PracticeRunner {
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
