import * as v from "valibot";

const NonEmptyString = v.pipe(v.string(), v.trim(), v.minLength(1));
const PositiveInt = v.pipe(v.number(), v.integer(), v.minValue(1));
const GradingScopeSchema = v.optional(v.picklist(["practice", "server-checkpoint"]), "practice");

const FixtureRefSchema = v.object({
  id: NonEmptyString,
  path: NonEmptyString,
  role: v.optional(v.picklist(["seed", "file", "reference"]), "file"),
});

const SqlOrderSpecSchema = v.object({
  columnIndex: v.pipe(v.number(), v.integer(), v.minValue(0)),
  direction: v.picklist(["ASC", "DESC"]),
});

const SqlExpectedResultSchema = v.object({
  columns: v.array(NonEmptyString),
  rows: v.array(v.array(v.unknown())),
  orderMatters: v.optional(v.boolean()),
  orderBy: v.optional(v.pipe(v.array(SqlOrderSpecSchema), v.minLength(1))),
  flexibleAliases: v.optional(v.array(NonEmptyString)),
});

const SqlCheckSpecSchema = v.object({
  fixtureId: NonEmptyString,
  expectedResult: v.optional(SqlExpectedResultSchema),
  compareDatabaseState: v.optional(v.boolean()),
  requireExplicitTransaction: v.optional(v.boolean()),
  booleanColumns: v.optional(v.array(NonEmptyString)),
});

const ChoiceOptionSchema = v.object({
  id: NonEmptyString,
  label: NonEmptyString,
  value: NonEmptyString,
  correct: v.boolean(),
});

const DomAttributeValueSchema = v.union([v.string(), v.boolean(), v.null()]);

const DomCheckSpecSchema = v.object({
  label: NonEmptyString,
  doctype: v.optional(NonEmptyString),
  selector: v.optional(NonEmptyString),
  count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  text: v.optional(v.string()),
  texts: v.optional(v.array(v.string())),
  attributes: v.optional(v.record(NonEmptyString, DomAttributeValueSchema)),
  associatedLabels: v.optional(v.array(v.string())),
  enabled: v.optional(v.boolean()),
  value: v.optional(v.string()),
  after: v.optional(NonEmptyString),
});

const ParseModeSchema = v.picklist(["fragment", "document"]);

const CssFixtureSchema = v.object({
  html: NonEmptyString,
  css: v.optional(v.string()),
});

const CssViewportSchema = v.object({
  width: PositiveInt,
  height: PositiveInt,
});

const CssMediaSchema = v.object({
  colorScheme: v.optional(v.picklist(["light", "dark"])),
  reducedMotion: v.optional(v.picklist(["no-preference", "reduce"])),
});

const CssInteractionSchema = v.object({
  action: v.picklist(["tab", "hover", "click"]),
  selector: v.optional(NonEmptyString),
});

const CssRectSchema = v.object({
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  x: v.optional(v.number()),
  y: v.optional(v.number()),
});

const CssAssertionSchema = v.object({
  label: NonEmptyString,
  selector: NonEmptyString,
  style: v.optional(v.record(NonEmptyString, v.string())),
  rect: v.optional(CssRectSchema),
  relativeTo: v.optional(NonEmptyString),
  fitsInline: v.optional(v.boolean()),
});

const CssScenarioSchema = v.object({
  label: NonEmptyString,
  viewport: v.optional(CssViewportSchema),
  media: v.optional(CssMediaSchema),
  interactions: v.optional(v.array(CssInteractionSchema)),
  checks: v.pipe(v.array(CssAssertionSchema), v.minLength(1)),
});

const CodeTestCaseSchema = v.object({
  label: NonEmptyString,
  args: v.array(v.unknown()),
  expected: v.optional(v.unknown()),
  expectedError: v.optional(NonEmptyString),
  preserveInput: v.optional(v.boolean()),
  returnsNewReference: v.optional(v.boolean()),
});

const ExerciseBaseFields = {
  id: NonEmptyString,
  version: PositiveInt,
  title: NonEmptyString,
  question: NonEmptyString,
  explanation: NonEmptyString,
  hint: v.optional(NonEmptyString),
  gradingScope: GradingScopeSchema,
  fixtures: v.optional(v.array(FixtureRefSchema)),
};

const MultipleChoiceExerciseSchema = v.object({
  ...ExerciseBaseFields,
  type: v.literal("multiple-choice"),
  code: v.optional(NonEmptyString),
  language: v.optional(NonEmptyString),
  options: v.pipe(v.array(ChoiceOptionSchema), v.minLength(2)),
});

const TextCompletionExerciseSchema = v.object({
  ...ExerciseBaseFields,
  type: v.literal("text-completion"),
  content: NonEmptyString,
  answer: NonEmptyString,
  acceptedAnswers: v.optional(v.array(NonEmptyString)),
  caseSensitive: v.optional(v.boolean(), true),
});

const CodeCompletionExerciseSchema = v.object({
  ...ExerciseBaseFields,
  type: v.literal("code-completion"),
  language: NonEmptyString,
  code: NonEmptyString,
  answer: NonEmptyString,
  async: v.optional(v.boolean()),
  parseMode: v.optional(ParseModeSchema),
  fixture: v.optional(CssFixtureSchema),
  expected: v.optional(v.unknown()),
  sqlCheck: v.optional(SqlCheckSpecSchema),
});

const CodeWritingExerciseSchema = v.object({
  ...ExerciseBaseFields,
  type: v.literal("code-writing"),
  language: NonEmptyString,
  instructions: v.pipe(v.array(NonEmptyString), v.minLength(1)),
  functionName: v.optional(NonEmptyString),
  async: v.optional(v.boolean()),
  parseMode: v.optional(ParseModeSchema),
  fixture: v.optional(CssFixtureSchema),
  preserveInput: v.optional(v.boolean()),
  returnsNewReference: v.optional(v.boolean()),
  initialCode: NonEmptyString,
  solutionCode: NonEmptyString,
  tests: v.optional(
    v.union([
      v.pipe(v.array(CodeTestCaseSchema), v.minLength(1)),
      v.pipe(v.array(CssScenarioSchema), v.minLength(1)),
      v.pipe(v.array(DomCheckSpecSchema), v.minLength(1)),
    ]),
  ),
  sqlCheck: v.optional(SqlCheckSpecSchema),
});

const ExerciseSourceSchema = v.variant("type", [
  MultipleChoiceExerciseSchema,
  TextCompletionExerciseSchema,
  CodeCompletionExerciseSchema,
  CodeWritingExerciseSchema,
]);

const LessonSourceSchema = v.object({
  id: NonEmptyString,
  version: v.optional(PositiveInt, 1),
  position: PositiveInt,
  title: NonEmptyString,
  objective: NonEmptyString,
  skills: v.pipe(v.array(NonEmptyString), v.minLength(1)),
  kind: v.picklist(["lesson", "checkpoint", "challenge"]),
  requires: v.array(NonEmptyString),
  explanationFile: v.optional(NonEmptyString),
  fixtures: v.optional(v.array(FixtureRefSchema)),
  exercises: v.pipe(v.array(ExerciseSourceSchema), v.minLength(1)),
});

export const ModuleSourceSchema = v.object({
  id: NonEmptyString,
  position: v.optional(PositiveInt),
  title: NonEmptyString,
  level: NonEmptyString,
  description: NonEmptyString,
  lessons: v.pipe(v.array(LessonSourceSchema), v.minLength(1)),
});

const CourseModuleEntrySchema = v.object({
  id: NonEmptyString,
  title: NonEmptyString,
  level: NonEmptyString,
  file: NonEmptyString,
  lessonCount: PositiveInt,
  exerciseCount: PositiveInt,
});

export const CourseManifestSchema = v.object({
  schemaVersion: v.literal(1),
  id: NonEmptyString,
  title: NonEmptyString,
  description: NonEmptyString,
  locale: NonEmptyString,
  language: NonEmptyString,
  version: PositiveInt,
  mode: v.picklist(["practice", "verified"]),
  prerequisites: v.array(NonEmptyString),
  runner: v.object({
    id: NonEmptyString,
    package: v.optional(NonEmptyString),
    version: v.optional(NonEmptyString),
  }),
  modules: v.pipe(v.array(CourseModuleEntrySchema), v.minLength(1)),
});

export type CourseManifestSource = v.InferOutput<typeof CourseManifestSchema>;
export type ModuleSource = v.InferOutput<typeof ModuleSourceSchema>;
export type ExerciseSource = v.InferOutput<typeof ExerciseSourceSchema>;
export type FixtureRefSource = v.InferOutput<typeof FixtureRefSchema>;
export type SqlCheckSpecSource = v.InferOutput<typeof SqlCheckSpecSchema>;
export type DomCheckSpecSource = v.InferOutput<typeof DomCheckSpecSchema>;
export type CssScenarioSpecSource = v.InferOutput<typeof CssScenarioSchema>;
export { CssScenarioSchema, DomCheckSpecSchema };
