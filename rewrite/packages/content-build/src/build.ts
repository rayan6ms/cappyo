import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Highlighter } from "shiki";
import * as v from "valibot";
import { createContentHighlighter, highlightCodeSnippet, renderLessonMarkdown } from "./markdown";
import {
  CourseManifestSchema,
  CssScenarioSchema,
  DomCheckSpecSchema,
  ModuleSourceSchema,
  type CssScenarioSpecSource,
  type DomCheckSpecSource,
  type ExerciseSource,
  type FixtureRefSource,
  type SqlCheckSpecSource,
} from "./schema";
import type {
  CssFixtureSpec,
  CssScenarioSpec,
  DomCheckSpec,
  PrivateGradingBundle,
  PrivateGradingManifest,
  PrivateGradingRule,
  PublicCatalog,
  PublicCatalogCourse,
  PublicCatalogLesson,
  PublicCatalogModule,
  PublicCodeTestCase,
  PublicExercise,
  PublicFixtureAsset,
  PublicLessonDocument,
  RunnerInfo,
  SqlCheckSpec,
} from "./types";
import { validateLoadedCourses, type LoadedCourse } from "./validate";

export interface BuildCoursesOptions {
  contentDir: string;
  publicOutDir: string;
  privateOutDir: string;
  playgroundOutDir?: string;
  checkOnly?: boolean;
}

export interface BuildCoursesResult {
  catalog: PublicCatalog;
  lessonFiles: Array<{
    assetPath: string;
    document: PublicLessonDocument;
  }>;
  privateManifest: PrivateGradingManifest;
  privateBundles: Array<{
    file: string;
    bundle: PrivateGradingBundle;
  }>;
}

function formatValibotIssues(
  sourceLabel: string,
  issues: [v.BaseIssue<unknown>, ...v.BaseIssue<unknown>[]],
): string[] {
  return issues.map((issue) => {
    const path = v.getDotPath(issue);
    return path ? `${sourceLabel} (${path}): ${issue.message}` : `${sourceLabel}: ${issue.message}`;
  });
}

function readJsonFile(filePath: string): unknown {
  const raw = readFileSync(filePath, "utf8");
  return JSON.parse(raw) as unknown;
}

function mapFixtures(
  courseId: string,
  fixtures: FixtureRefSource[] | undefined,
): PublicFixtureAsset[] {
  if (!fixtures || fixtures.length === 0) {
    return [];
  }
  return fixtures.map((fixture) => ({
    id: fixture.id,
    role: fixture.role,
    assetPath: `courses/${courseId}/fixtures/${fixture.id}-${basename(fixture.path)}`,
  }));
}

function normalizeSqlCheck(spec: SqlCheckSpecSource): SqlCheckSpec {
  return {
    fixtureId: spec.fixtureId,
    ...(spec.expectedResult !== undefined
      ? {
          expectedResult: {
            columns: spec.expectedResult.columns,
            rows: spec.expectedResult.rows,
            ...(spec.expectedResult.orderMatters !== undefined
              ? { orderMatters: spec.expectedResult.orderMatters }
              : {}),
            ...(spec.expectedResult.orderBy !== undefined
              ? { orderBy: spec.expectedResult.orderBy }
              : {}),
            ...(spec.expectedResult.flexibleAliases !== undefined
              ? { flexibleAliases: spec.expectedResult.flexibleAliases }
              : {}),
          },
        }
      : {}),
    ...(spec.compareDatabaseState !== undefined
      ? { compareDatabaseState: spec.compareDatabaseState }
      : {}),
    ...(spec.requireExplicitTransaction !== undefined
      ? { requireExplicitTransaction: spec.requireExplicitTransaction }
      : {}),
    ...(spec.booleanColumns !== undefined ? { booleanColumns: spec.booleanColumns } : {}),
  };
}

function normalizeCssFixture(fixture: { html: string; css?: string | undefined }): CssFixtureSpec {
  return {
    html: fixture.html,
    ...(fixture.css !== undefined ? { css: fixture.css } : {}),
  };
}

function normalizeCssScenarios(scenarios: CssScenarioSpecSource[]): CssScenarioSpec[] {
  return scenarios.map((scenario) => ({
    label: scenario.label,
    ...(scenario.viewport !== undefined ? { viewport: scenario.viewport } : {}),
    ...(scenario.media !== undefined
      ? {
          media: {
            ...(scenario.media.colorScheme !== undefined
              ? { colorScheme: scenario.media.colorScheme }
              : {}),
            ...(scenario.media.reducedMotion !== undefined
              ? { reducedMotion: scenario.media.reducedMotion }
              : {}),
          },
        }
      : {}),
    ...(scenario.interactions !== undefined
      ? {
          interactions: scenario.interactions.map((interaction) => ({
            action: interaction.action,
            ...(interaction.selector !== undefined ? { selector: interaction.selector } : {}),
          })),
        }
      : {}),
    checks: scenario.checks.map((check) => ({
      label: check.label,
      selector: check.selector,
      ...(check.style !== undefined ? { style: check.style } : {}),
      ...(check.rect !== undefined
        ? {
            rect: {
              ...(check.rect.width !== undefined ? { width: check.rect.width } : {}),
              ...(check.rect.height !== undefined ? { height: check.rect.height } : {}),
              ...(check.rect.x !== undefined ? { x: check.rect.x } : {}),
              ...(check.rect.y !== undefined ? { y: check.rect.y } : {}),
            },
          }
        : {}),
      ...(check.relativeTo !== undefined ? { relativeTo: check.relativeTo } : {}),
      ...(check.fitsInline !== undefined ? { fitsInline: check.fitsInline } : {}),
    })),
  }));
}

function normalizeDomChecks(checks: DomCheckSpecSource[]): DomCheckSpec[] {
  return checks.map((check) => ({
    label: check.label,
    ...(check.doctype !== undefined ? { doctype: check.doctype } : {}),
    ...(check.selector !== undefined ? { selector: check.selector } : {}),
    ...(check.count !== undefined ? { count: check.count } : {}),
    ...(check.text !== undefined ? { text: check.text } : {}),
    ...(check.texts !== undefined ? { texts: check.texts } : {}),
    ...(check.attributes !== undefined ? { attributes: check.attributes } : {}),
    ...(check.associatedLabels !== undefined ? { associatedLabels: check.associatedLabels } : {}),
    ...(check.enabled !== undefined ? { enabled: check.enabled } : {}),
    ...(check.value !== undefined ? { value: check.value } : {}),
    ...(check.after !== undefined ? { after: check.after } : {}),
  }));
}

function splitExercise(
  courseId: string,
  exercise: ExerciseSource,
  highlighter: Highlighter,
): {
  publicExercise: PublicExercise;
  privateRule?: PrivateGradingRule;
} {
  const isServerCheckpoint = exercise.gradingScope === "server-checkpoint";
  const mappedFixtures = mapFixtures(courseId, exercise.fixtures);
  const base = {
    id: exercise.id,
    version: exercise.version,
    title: exercise.title,
    question: exercise.question,
    gradingScope: exercise.gradingScope,
    ...(exercise.hint !== undefined ? { hint: exercise.hint } : {}),
    ...(mappedFixtures.length > 0 ? { fixtures: mappedFixtures } : {}),
  };

  switch (exercise.type) {
    case "multiple-choice": {
      const correctOption = exercise.options.find((opt) => opt.correct);
      if (!correctOption) {
        throw new Error(`Exercise "${exercise.id}" is missing correct option.`);
      }
      const publicOptions = exercise.options.map(({ id, label, value }) => ({
        id,
        label,
        value,
      }));
      const highlightedCodeHtml =
        exercise.code !== undefined
          ? highlightCodeSnippet(
              highlighter,
              exercise.code,
              exercise.language,
              `Código da atividade ${exercise.title}`,
            )
          : undefined;

      const publicExercise: PublicExercise = {
        ...base,
        type: "multiple-choice",
        ...(exercise.code !== undefined ? { code: exercise.code } : {}),
        ...(exercise.language !== undefined ? { language: exercise.language } : {}),
        ...(highlightedCodeHtml !== undefined ? { highlightedCodeHtml } : {}),
        options: publicOptions,
        ...(!isServerCheckpoint
          ? {
              practiceCheck: { correctOptionId: correctOption.id },
              workedSolution: {
                explanation: exercise.explanation,
                ...(exercise.hint !== undefined ? { hint: exercise.hint } : {}),
                answer: correctOption.label,
              },
            }
          : {}),
      };

      if (isServerCheckpoint) {
        return {
          publicExercise,
          privateRule: {
            exerciseId: exercise.id,
            version: exercise.version,
            type: "multiple-choice",
            correctOptionId: correctOption.id,
            explanation: exercise.explanation,
          },
        };
      }
      return { publicExercise };
    }

    case "text-completion": {
      const publicExercise: PublicExercise = {
        ...base,
        type: "text-completion",
        content: exercise.content,
        caseSensitive: exercise.caseSensitive,
        ...(!isServerCheckpoint
          ? {
              practiceCheck: {
                answer: exercise.answer,
                ...(exercise.acceptedAnswers !== undefined
                  ? { acceptedAnswers: exercise.acceptedAnswers }
                  : {}),
                caseSensitive: exercise.caseSensitive,
              },
              workedSolution: {
                explanation: exercise.explanation,
                ...(exercise.hint !== undefined ? { hint: exercise.hint } : {}),
                answer: exercise.answer,
              },
            }
          : {}),
      };

      if (isServerCheckpoint) {
        return {
          publicExercise,
          privateRule: {
            exerciseId: exercise.id,
            version: exercise.version,
            type: "text-completion",
            answer: exercise.answer,
            ...(exercise.acceptedAnswers !== undefined
              ? { acceptedAnswers: exercise.acceptedAnswers }
              : {}),
            caseSensitive: exercise.caseSensitive,
            explanation: exercise.explanation,
          },
        };
      }
      return { publicExercise };
    }

    case "code-completion": {
      const highlightedTemplateHtml = highlightCodeSnippet(
        highlighter,
        exercise.code,
        exercise.language,
        `Modelo de código para ${exercise.title}`,
      );
      const solvedCode = exercise.code.replace("{{blank}}", exercise.answer);
      const highlightedSolutionHtml = highlightCodeSnippet(
        highlighter,
        solvedCode,
        exercise.language,
        `Solução comentada para ${exercise.title}`,
      );
      const normalizedSqlCheck = exercise.sqlCheck
        ? normalizeSqlCheck(exercise.sqlCheck)
        : undefined;
      const parsedDomChecks =
        exercise.parseMode !== undefined
          ? v.parse(v.array(DomCheckSpecSchema), exercise.expected)
          : undefined;
      const normalizedDomChecks = parsedDomChecks ? normalizeDomChecks(parsedDomChecks) : undefined;
      const parsedCssScenarios =
        exercise.fixture !== undefined
          ? v.parse(v.array(CssScenarioSchema), exercise.expected)
          : undefined;
      const normalizedCssScenarios = parsedCssScenarios
        ? normalizeCssScenarios(parsedCssScenarios)
        : undefined;
      const normalizedCssFixture = exercise.fixture
        ? normalizeCssFixture(exercise.fixture)
        : undefined;

      const publicExercise: PublicExercise = {
        ...base,
        type: "code-completion",
        language: exercise.language,
        code: exercise.code,
        ...(exercise.async !== undefined ? { async: exercise.async } : {}),
        ...(exercise.parseMode !== undefined ? { parseMode: exercise.parseMode } : {}),
        ...(normalizedCssFixture !== undefined ? { cssFixture: normalizedCssFixture } : {}),
        highlightedTemplateHtml,
        ...(!isServerCheckpoint
          ? {
              practiceCheck: {
                ...(normalizedDomChecks === undefined &&
                normalizedCssScenarios === undefined &&
                exercise.expected !== undefined
                  ? { expected: exercise.expected }
                  : {}),
                ...(normalizedSqlCheck !== undefined ? { sqlCheck: normalizedSqlCheck } : {}),
                ...(normalizedDomChecks !== undefined ? { domChecks: normalizedDomChecks } : {}),
                ...(normalizedCssScenarios !== undefined
                  ? { cssScenarios: normalizedCssScenarios }
                  : {}),
              },
              workedSolution: {
                explanation: exercise.explanation,
                ...(exercise.hint !== undefined ? { hint: exercise.hint } : {}),
                answer: exercise.answer,
                code: solvedCode,
                highlightedCodeHtml: highlightedSolutionHtml,
              },
            }
          : {}),
      };

      if (isServerCheckpoint) {
        return {
          publicExercise,
          privateRule: {
            exerciseId: exercise.id,
            version: exercise.version,
            type: "code-completion",
            answer: exercise.answer,
            ...(exercise.expected !== undefined ? { expected: exercise.expected } : {}),
            ...(normalizedSqlCheck !== undefined ? { sqlCheck: normalizedSqlCheck } : {}),
            explanation: exercise.explanation,
          },
        };
      }
      return { publicExercise };
    }

    case "code-writing": {
      const highlightedSolutionHtml = highlightCodeSnippet(
        highlighter,
        exercise.solutionCode,
        exercise.language,
        `Solução comentada para ${exercise.title}`,
      );
      const isDomExercise = exercise.parseMode !== undefined;
      const isCssExercise = exercise.fixture !== undefined;
      const normalizedDomChecks =
        isDomExercise && exercise.tests !== undefined
          ? normalizeDomChecks(v.parse(v.array(DomCheckSpecSchema), exercise.tests))
          : undefined;
      const normalizedCssScenarios =
        isCssExercise && exercise.tests !== undefined
          ? normalizeCssScenarios(v.parse(v.array(CssScenarioSchema), exercise.tests))
          : undefined;
      const normalizedCssFixture = exercise.fixture
        ? normalizeCssFixture(exercise.fixture)
        : undefined;
      const normalizedTests: PublicCodeTestCase[] | undefined =
        !isDomExercise && !isCssExercise && exercise.tests !== undefined
          ? exercise.tests.map((testCase) => {
              if (!("args" in testCase)) {
                throw new Error(`Expected function test case with args on "${exercise.id}".`);
              }
              const effectivePreserveInput = testCase.preserveInput ?? exercise.preserveInput;
              const effectiveReturnsNewReference =
                testCase.returnsNewReference ?? exercise.returnsNewReference;
              return {
                label: testCase.label,
                args: testCase.args,
                ...(testCase.expected !== undefined ? { expected: testCase.expected } : {}),
                ...(testCase.expectedError !== undefined
                  ? { expectedError: testCase.expectedError }
                  : {}),
                ...(effectivePreserveInput !== undefined
                  ? { preserveInput: effectivePreserveInput }
                  : {}),
                ...(effectiveReturnsNewReference !== undefined
                  ? { returnsNewReference: effectiveReturnsNewReference }
                  : {}),
              };
            })
          : undefined;
      const normalizedSqlCheck = exercise.sqlCheck
        ? normalizeSqlCheck(exercise.sqlCheck)
        : undefined;
      const publicTests =
        normalizedTests !== undefined
          ? isServerCheckpoint
            ? normalizedTests.map(({ label, args }) => ({ label, args }))
            : normalizedTests
          : undefined;

      const publicExercise: PublicExercise = {
        ...base,
        type: "code-writing",
        language: exercise.language,
        instructions: exercise.instructions,
        ...(exercise.functionName !== undefined ? { functionName: exercise.functionName } : {}),
        ...(exercise.async !== undefined ? { async: exercise.async } : {}),
        ...(exercise.parseMode !== undefined ? { parseMode: exercise.parseMode } : {}),
        ...(normalizedCssFixture !== undefined ? { cssFixture: normalizedCssFixture } : {}),
        initialCode: exercise.initialCode,
        ...(publicTests !== undefined ? { tests: publicTests } : {}),
        ...(!isServerCheckpoint && normalizedSqlCheck !== undefined
          ? { sqlCheck: normalizedSqlCheck }
          : {}),
        ...(!isServerCheckpoint && normalizedDomChecks !== undefined
          ? { domChecks: normalizedDomChecks }
          : {}),
        ...(!isServerCheckpoint && normalizedCssScenarios !== undefined
          ? { cssScenarios: normalizedCssScenarios }
          : {}),
        ...(!isServerCheckpoint
          ? {
              workedSolution: {
                explanation: exercise.explanation,
                ...(exercise.hint !== undefined ? { hint: exercise.hint } : {}),
                code: exercise.solutionCode,
                highlightedCodeHtml: highlightedSolutionHtml,
              },
            }
          : {}),
      };

      if (isServerCheckpoint) {
        return {
          publicExercise,
          privateRule: {
            exerciseId: exercise.id,
            version: exercise.version,
            type: "code-writing",
            solutionCode: exercise.solutionCode,
            ...(normalizedTests !== undefined ? { tests: normalizedTests } : {}),
            ...(normalizedSqlCheck !== undefined ? { sqlCheck: normalizedSqlCheck } : {}),
            explanation: exercise.explanation,
          },
        };
      }
      return { publicExercise };
    }
    default: {
      const unexpected: never = exercise;
      throw new Error(`Unsupported exercise: ${JSON.stringify(unexpected)}`);
    }
  }
}

function buildFallbackExplanationMarkdown(lesson: {
  objective: string;
  skills: string[];
  kind: "lesson" | "checkpoint" | "challenge";
}): string {
  const heading =
    lesson.kind === "challenge"
      ? "## Desafio de consolidação"
      : lesson.kind === "checkpoint"
        ? "## Checkpoint de verificação"
        : "## Objetivo da lição";
  const skillsList = lesson.skills.map((skill) => `- ${skill}`).join("\n");
  return [
    heading,
    "",
    lesson.objective,
    "",
    "### Habilidades praticadas",
    "",
    skillsList,
    "",
    "Resolva as atividades abaixo em ordem para consolidar o conceito e receber retorno imediato em cada passo.",
    "",
  ].join("\n");
}

export async function buildCourses(options: BuildCoursesOptions): Promise<BuildCoursesResult> {
  const coursesRoot = resolve(options.contentDir, "courses");
  if (!existsSync(coursesRoot)) {
    throw new Error(`Courses directory not found: ${coursesRoot}`);
  }

  const courseEntries = readdirSync(coursesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();

  if (courseEntries.length === 0) {
    throw new Error(`No course directories found under ${coursesRoot}`);
  }

  const schemaErrors: string[] = [];
  const loadedCourses: LoadedCourse[] = [];

  for (const dirName of courseEntries) {
    const courseDir = join(coursesRoot, dirName);
    const manifestPath = join(courseDir, "course.json");
    if (!existsSync(manifestPath)) {
      schemaErrors.push(`Missing course manifest: ${manifestPath}`);
      continue;
    }

    let rawManifest: unknown;
    try {
      rawManifest = readJsonFile(manifestPath);
    } catch (error) {
      schemaErrors.push(
        `Invalid JSON in ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }

    const parsedManifest = v.safeParse(CourseManifestSchema, rawManifest);
    if (!parsedManifest.success) {
      schemaErrors.push(...formatValibotIssues(manifestPath, parsedManifest.issues));
      continue;
    }

    const loadedModules: LoadedCourse["modules"] = [];
    for (const modEntry of parsedManifest.output.modules) {
      const modulePath = resolve(courseDir, modEntry.file);
      if (!existsSync(modulePath)) {
        schemaErrors.push(
          `Course "${parsedManifest.output.id}": module file not found (${modEntry.file}).`,
        );
        continue;
      }

      let rawModule: unknown;
      try {
        rawModule = readJsonFile(modulePath);
      } catch (error) {
        schemaErrors.push(
          `Invalid JSON in ${modulePath}: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }

      const parsedModule = v.safeParse(ModuleSourceSchema, rawModule);
      if (!parsedModule.success) {
        schemaErrors.push(...formatValibotIssues(modulePath, parsedModule.issues));
        continue;
      }

      loadedModules.push({
        sourceFile: modulePath,
        data: parsedModule.output,
      });
    }

    loadedCourses.push({
      courseDir,
      manifest: parsedManifest.output,
      modules: loadedModules,
    });
  }

  if (schemaErrors.length > 0) {
    throw new Error(`Content schema validation failed:\n- ${schemaErrors.join("\n- ")}`);
  }

  const semanticErrors = validateLoadedCourses(loadedCourses);
  if (semanticErrors.length > 0) {
    throw new Error(`Content contract validation failed:\n- ${semanticErrors.join("\n- ")}`);
  }

  const highlighter = await createContentHighlighter();
  const catalogCourses: PublicCatalogCourse[] = [];
  const lessonFiles: BuildCoursesResult["lessonFiles"] = [];
  const privateBundles: BuildCoursesResult["privateBundles"] = [];
  const fixtureCopies = new Map<string, string>();

  try {
    for (const loaded of loadedCourses) {
      const { courseDir, manifest, modules } = loaded;
      const catalogModules: PublicCatalogModule[] = [];

      const normalizedRunner: RunnerInfo = {
        id: manifest.runner.id,
        ...(manifest.runner.package !== undefined ? { package: manifest.runner.package } : {}),
        ...(manifest.runner.version !== undefined ? { version: manifest.runner.version } : {}),
      };

      const courseFixturesDir = join(courseDir, "fixtures");
      if (existsSync(courseFixturesDir)) {
        for (const entry of readdirSync(courseFixturesDir, { withFileTypes: true })) {
          if (entry.isFile()) {
            const dest = `courses/${manifest.id}/fixtures/${entry.name}`;
            fixtureCopies.set(dest, join(courseFixturesDir, entry.name));
          }
        }
      }

      for (const modWrapper of modules) {
        const mod = modWrapper.data;
        const catalogLessons: PublicCatalogLesson[] = [];

        for (const lesson of mod.lessons) {
          const explanationMarkdown =
            lesson.explanationFile !== undefined
              ? readFileSync(resolve(courseDir, lesson.explanationFile), "utf8")
              : buildFallbackExplanationMarkdown(lesson);
          const explanationHtml = renderLessonMarkdown(explanationMarkdown, highlighter);

          const publicExercises: PublicExercise[] = [];
          const privateRules: PrivateGradingRule[] = [];

          for (const exercise of lesson.exercises) {
            const split = splitExercise(manifest.id, exercise, highlighter);
            publicExercises.push(split.publicExercise);
            if (split.privateRule) {
              privateRules.push(split.privateRule);
            }
            for (const fixture of exercise.fixtures ?? []) {
              const dest = `courses/${manifest.id}/fixtures/${fixture.id}-${basename(fixture.path)}`;
              fixtureCopies.set(dest, resolve(courseDir, fixture.path));
            }
          }

          for (const fixture of lesson.fixtures ?? []) {
            const dest = `courses/${manifest.id}/fixtures/${fixture.id}-${basename(fixture.path)}`;
            fixtureCopies.set(dest, resolve(courseDir, fixture.path));
          }

          const assetPath = `courses/${manifest.id}/lessons/${lesson.id}.v${String(lesson.version)}.json`;
          const lessonDocument: PublicLessonDocument = {
            schemaVersion: 1,
            courseId: manifest.id,
            courseVersion: manifest.version,
            moduleId: mod.id,
            id: lesson.id,
            version: lesson.version,
            position: lesson.position,
            title: lesson.title,
            objective: lesson.objective,
            skills: lesson.skills,
            kind: lesson.kind,
            requires: lesson.requires,
            runner: normalizedRunner,
            explanationHtml,
            fixtures: mapFixtures(manifest.id, lesson.fixtures),
            exercises: publicExercises,
          };

          lessonFiles.push({ assetPath, document: lessonDocument });

          if (privateRules.length > 0) {
            const privateFile = `courses/${manifest.id}/lessons/${lesson.id}.v${String(lesson.version)}.grading.json`;
            privateBundles.push({
              file: privateFile,
              bundle: {
                schemaVersion: 1,
                courseId: manifest.id,
                lessonId: lesson.id,
                lessonVersion: lesson.version,
                rules: privateRules,
              },
            });
          }

          catalogLessons.push({
            id: lesson.id,
            version: lesson.version,
            position: lesson.position,
            title: lesson.title,
            objective: lesson.objective,
            skills: lesson.skills,
            kind: lesson.kind,
            requires: lesson.requires,
            exerciseCount: lesson.exercises.filter((ex) => ex.gradingScope !== "server-checkpoint")
              .length,
            hasServerCheckpoint: privateRules.length > 0,
            assetPath,
          });
        }

        catalogModules.push({
          id: mod.id,
          title: mod.title,
          level: mod.level,
          description: mod.description,
          lessonCount: catalogLessons.length,
          exerciseCount: catalogLessons.reduce((sum, item) => sum + item.exerciseCount, 0),
          lessons: catalogLessons,
        });
      }

      catalogCourses.push({
        id: manifest.id,
        version: manifest.version,
        title: manifest.title,
        description: manifest.description,
        locale: manifest.locale,
        language: manifest.language,
        mode: manifest.mode,
        prerequisites: manifest.prerequisites,
        runner: normalizedRunner,
        modules: catalogModules,
      });
    }
  } finally {
    highlighter.dispose();
  }

  const catalog: PublicCatalog = {
    schemaVersion: 1,
    courses: catalogCourses,
  };

  const privateManifest: PrivateGradingManifest = {
    schemaVersion: 1,
    publicAssetsExcludePrivateGrading: true,
    bundles: privateBundles.map(({ file, bundle }) => ({
      courseId: bundle.courseId,
      lessonId: bundle.lessonId,
      lessonVersion: bundle.lessonVersion,
      file,
      checkpointCount: bundle.rules.length,
    })),
  };

  if (!options.checkOnly) {
    const publicDir = resolve(options.publicOutDir);
    const privateDir = resolve(options.privateOutDir);
    if (
      privateDir === publicDir ||
      privateDir.startsWith(`${publicDir}/`) ||
      publicDir.startsWith(`${privateDir}/`)
    ) {
      throw new Error(
        "Asset boundary violation: privateOutDir and publicOutDir must be disjoint directories.",
      );
    }

    rmSync(publicDir, { recursive: true, force: true });
    rmSync(privateDir, { recursive: true, force: true });

    mkdirSync(publicDir, { recursive: true });
    mkdirSync(privateDir, { recursive: true });

    writeFileSync(join(publicDir, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`);

    for (const item of lessonFiles) {
      const targetPath = join(publicDir, item.assetPath);
      mkdirSync(resolve(targetPath, ".."), { recursive: true });
      writeFileSync(targetPath, `${JSON.stringify(item.document, null, 2)}\n`);
    }

    for (const [destRelative, sourcePath] of fixtureCopies.entries()) {
      const targetPath = join(publicDir, destRelative);
      mkdirSync(resolve(targetPath, ".."), { recursive: true });
      copyFileSync(sourcePath, targetPath);
    }

    if (options.playgroundOutDir) {
      const playgroundCoursesDir = resolve(options.playgroundOutDir, "courses");
      rmSync(playgroundCoursesDir, { recursive: true, force: true });
      for (const [destRelative, sourcePath] of fixtureCopies.entries()) {
        if (!destRelative.startsWith("courses/")) {
          continue;
        }
        const targetPath = join(resolve(options.playgroundOutDir), destRelative);
        mkdirSync(resolve(targetPath, ".."), { recursive: true });
        copyFileSync(sourcePath, targetPath);
      }
    }

    writeFileSync(
      join(privateDir, "manifest.json"),
      `${JSON.stringify(privateManifest, null, 2)}\n`,
    );

    for (const item of privateBundles) {
      const targetPath = join(privateDir, item.file);
      mkdirSync(resolve(targetPath, ".."), { recursive: true });
      writeFileSync(targetPath, `${JSON.stringify(item.bundle, null, 2)}\n`);
    }
  }

  return {
    catalog,
    lessonFiles,
    privateManifest,
    privateBundles,
  };
}
