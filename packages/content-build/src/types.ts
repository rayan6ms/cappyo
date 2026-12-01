export interface RunnerInfo {
  id: string;
  package?: string;
  version?: string;
}

export interface DomCheckSpec {
  label: string;
  doctype?: string;
  selector?: string;
  count?: number;
  text?: string;
  texts?: string[];
  attributes?: Record<string, string | boolean | null>;
  associatedLabels?: string[];
  enabled?: boolean;
  value?: string;
  after?: string;
}

export interface CssFixtureSpec {
  html: string;
  css?: string;
}

export interface CssViewportSpec {
  width: number;
  height: number;
}

export interface CssMediaSpec {
  colorScheme?: "light" | "dark";
  reducedMotion?: "no-preference" | "reduce";
}

export interface CssInteractionSpec {
  action: "tab" | "hover" | "click";
  selector?: string;
}

export interface CssRectSpec {
  width?: number;
  height?: number;
  x?: number;
  y?: number;
}

export interface CssAssertionSpec {
  label: string;
  selector: string;
  style?: Record<string, string>;
  rect?: CssRectSpec;
  relativeTo?: string;
  fitsInline?: boolean;
}

export interface CssScenarioSpec {
  label: string;
  viewport?: CssViewportSpec;
  media?: CssMediaSpec;
  interactions?: CssInteractionSpec[];
  checks: CssAssertionSpec[];
}

export interface PublicFixtureAsset {
  id: string;
  assetPath: string;
  role: "seed" | "file" | "reference";
}

export interface SqlOrderSpec {
  columnIndex: number;
  direction: "ASC" | "DESC";
}

export interface SqlExpectedResult {
  columns: string[];
  rows: unknown[][];
  orderMatters?: boolean;
  orderBy?: SqlOrderSpec[];
  flexibleAliases?: string[];
}

export interface SqlCheckSpec {
  fixtureId: string;
  expectedResult?: SqlExpectedResult;
  compareDatabaseState?: boolean;
  requireExplicitTransaction?: boolean;
  booleanColumns?: string[];
}

export interface PublicCatalogLesson {
  id: string;
  version: number;
  position: number;
  title: string;
  objective: string;
  skills: string[];
  kind: "lesson" | "checkpoint" | "challenge";
  requires: string[];
  exerciseCount: number;
  hasServerCheckpoint: boolean;
  assetPath: string;
}

export interface PublicCatalogModule {
  id: string;
  title: string;
  level: string;
  description: string;
  lessonCount: number;
  exerciseCount: number;
  lessons: PublicCatalogLesson[];
}

export interface PublicCatalogCourse {
  id: string;
  version: number;
  title: string;
  description: string;
  locale: string;
  language: string;
  mode: "practice" | "verified";
  prerequisites: string[];
  runner: RunnerInfo;
  modules: PublicCatalogModule[];
}

export interface PublicCatalog {
  schemaVersion: 1;
  courses: PublicCatalogCourse[];
}

export interface PublicChoiceOption {
  id: string;
  label: string;
  value: string;
}

export interface PublicCodeTestCase {
  label: string;
  args: unknown[];
  expected?: unknown;
  expectedError?: string;
  preserveInput?: boolean;
  returnsNewReference?: boolean;
}

export interface WorkedSolution {
  explanation: string;
  hint?: string;
  answer?: string;
  code?: string;
  highlightedCodeHtml?: string;
}

interface PublicExerciseBase {
  id: string;
  version: number;
  title: string;
  question: string;
  gradingScope: "practice" | "server-checkpoint";
  hint?: string;
  fixtures?: PublicFixtureAsset[];
}

export interface PublicMultipleChoiceExercise extends PublicExerciseBase {
  type: "multiple-choice";
  code?: string;
  language?: string;
  highlightedCodeHtml?: string;
  options: PublicChoiceOption[];
  practiceCheck?: {
    correctOptionId: string;
  };
  workedSolution?: WorkedSolution;
}

export interface PublicTextCompletionExercise extends PublicExerciseBase {
  type: "text-completion";
  content: string;
  caseSensitive: boolean;
  practiceCheck?: {
    answer: string;
    acceptedAnswers?: string[];
    caseSensitive: boolean;
  };
  workedSolution?: WorkedSolution;
}

export interface PublicCodeCompletionExercise extends PublicExerciseBase {
  type: "code-completion";
  language: string;
  code: string;
  async?: boolean;
  parseMode?: "fragment" | "document";
  cssFixture?: CssFixtureSpec;
  highlightedTemplateHtml: string;
  practiceCheck?: {
    expected?: unknown;
    sqlCheck?: SqlCheckSpec;
    domChecks?: DomCheckSpec[];
    cssScenarios?: CssScenarioSpec[];
  };
  workedSolution?: WorkedSolution;
}

export interface PublicCodeWritingExercise extends PublicExerciseBase {
  type: "code-writing";
  language: string;
  instructions: string[];
  functionName?: string;
  async?: boolean;
  parseMode?: "fragment" | "document";
  cssFixture?: CssFixtureSpec;
  initialCode: string;
  tests?: PublicCodeTestCase[];
  sqlCheck?: SqlCheckSpec;
  domChecks?: DomCheckSpec[];
  cssScenarios?: CssScenarioSpec[];
  workedSolution?: WorkedSolution;
}

export type PublicExercise =
  | PublicMultipleChoiceExercise
  | PublicTextCompletionExercise
  | PublicCodeCompletionExercise
  | PublicCodeWritingExercise;

export interface PublicLessonDocument {
  schemaVersion: 1;
  courseId: string;
  courseVersion: number;
  moduleId: string;
  id: string;
  version: number;
  position: number;
  title: string;
  objective: string;
  skills: string[];
  kind: "lesson" | "checkpoint" | "challenge";
  requires: string[];
  runner: RunnerInfo;
  explanationHtml: string;
  fixtures: PublicFixtureAsset[];
  exercises: PublicExercise[];
}

export type PrivateGradingRule =
  | {
      exerciseId: string;
      version: number;
      type: "multiple-choice";
      correctOptionId: string;
      explanation: string;
    }
  | {
      exerciseId: string;
      version: number;
      type: "text-completion";
      answer: string;
      acceptedAnswers?: string[];
      caseSensitive: boolean;
      explanation: string;
    }
  | {
      exerciseId: string;
      version: number;
      type: "code-completion";
      answer: string;
      expected?: unknown;
      sqlCheck?: SqlCheckSpec;
      explanation: string;
    }
  | {
      exerciseId: string;
      version: number;
      type: "code-writing";
      solutionCode: string;
      tests?: PublicCodeTestCase[];
      sqlCheck?: SqlCheckSpec;
      explanation: string;
    };

export interface PrivateGradingBundle {
  schemaVersion: 1;
  courseId: string;
  lessonId: string;
  lessonVersion: number;
  rules: PrivateGradingRule[];
}

export interface PrivateGradingManifest {
  schemaVersion: 1;
  publicAssetsExcludePrivateGrading: true;
  bundles: Array<{
    courseId: string;
    lessonId: string;
    lessonVersion: number;
    file: string;
    checkpointCount: number;
  }>;
}
