import type {
  CssFixtureSpec,
  CssScenarioSpec,
  DomCheckSpec,
  PublicCodeTestCase,
  SqlCheckSpec,
} from "@cappyo/content-build/types";

export interface RunnerCaseResult {
  label: string;
  passed: boolean;
  actual?: unknown;
  expected?: unknown;
  expectedError?: string;
  error?: string;
}

export interface RunnerTableResult {
  columns: string[];
  rows: unknown[][];
}

export interface RunnerRequest {
  kind: "code-completion" | "code-writing";
  code: string;
  expected?: unknown;
  functionName?: string;
  async?: boolean;
  parseMode?: "fragment" | "document";
  tests?: PublicCodeTestCase[];
  sqlCheck?: SqlCheckSpec;
  domChecks?: DomCheckSpec[];
  cssFixture?: CssFixtureSpec;
  cssScenarios?: CssScenarioSpec[];
  solutionCode?: string;
  fixtures?: Record<string, string>;
  timeoutMs?: number;
}

export interface RunnerResult {
  ok: boolean;
  passed: boolean;
  output: string[];
  value?: unknown;
  table?: RunnerTableResult;
  caseResults?: RunnerCaseResult[];
  error?: string;
  timedOut?: boolean;
  aborted?: boolean;
  durationMs: number;
}

export interface PracticeRunner {
  run(request: RunnerRequest): Promise<RunnerResult>;
  stop(): void;
  dispose(): void;
}

export interface WorkerRunMessage {
  id: number;
  request: RunnerRequest;
}

export interface WorkerResultMessage {
  id: number;
  result: RunnerResult;
}
