import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import * as v from "valibot";
import {
  CssScenarioSchema,
  DomCheckSpecSchema,
  type CourseManifestSource,
  type CssScenarioSpecSource,
  type DomCheckSpecSource,
  type ExerciseSource,
  type FixtureRefSource,
  type ModuleSource,
  type SqlCheckSpecSource,
} from "./schema";

export interface LoadedCourse {
  courseDir: string;
  manifest: CourseManifestSource;
  modules: Array<{
    sourceFile: string;
    data: ModuleSource;
  }>;
}

function isInsideDir(baseDir: string, targetPath: string): boolean {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(targetPath);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(`${resolvedBase}${sep}`);
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = 0;
  while (true) {
    const found = haystack.indexOf(needle, index);
    if (found === -1) {
      return count;
    }
    count += 1;
    index = found + needle.length;
  }
}

function validateFixtureRefs(
  fixtures: FixtureRefSource[] | undefined,
  courseDir: string,
  ownerLabel: string,
  errors: string[],
): Set<string> {
  const seenIds = new Set<string>();
  if (!fixtures) {
    return seenIds;
  }
  for (const fixture of fixtures) {
    if (seenIds.has(fixture.id)) {
      errors.push(`${ownerLabel}: duplicate fixture id "${fixture.id}".`);
    }
    seenIds.add(fixture.id);

    const fullPath = resolve(courseDir, fixture.path);
    if (!isInsideDir(courseDir, fullPath)) {
      errors.push(
        `${ownerLabel}: fixture "${fixture.id}" path "${fixture.path}" escapes course directory.`,
      );
      continue;
    }
    if (!existsSync(fullPath)) {
      errors.push(`${ownerLabel}: fixture "${fixture.id}" file "${fixture.path}" does not exist.`);
    }
  }
  return seenIds;
}

function validateSqlCheck(
  sqlCheck: SqlCheckSpecSource,
  availableFixtureIds: Set<string>,
  label: string,
  errors: string[],
): void {
  if (!availableFixtureIds.has(sqlCheck.fixtureId)) {
    errors.push(`${label}: sqlCheck references unknown fixture "${sqlCheck.fixtureId}".`);
  }
  if (!sqlCheck.expectedResult && sqlCheck.compareDatabaseState !== true) {
    errors.push(`${label}: sqlCheck must define expectedResult or compareDatabaseState: true.`);
  }
}

function validateCssScenarios(
  scenarios: CssScenarioSpecSource[],
  label: string,
  errors: string[],
): void {
  if (scenarios.length === 0) {
    errors.push(`${label}: CSS exercise must define at least one scenario.`);
    return;
  }
  for (const scenario of scenarios) {
    for (const check of scenario.checks) {
      if (check.style === undefined && check.rect === undefined && check.fitsInline === undefined) {
        errors.push(
          `${label}: CSS check "${check.label}" in scenario "${scenario.label}" must define style, rect, or fitsInline.`,
        );
      }
    }
  }
}

function validateDomChecks(checks: DomCheckSpecSource[], label: string, errors: string[]): void {
  if (checks.length === 0) {
    errors.push(`${label}: DOM exercise must define at least one DOM check.`);
    return;
  }
  for (const check of checks) {
    if (!check.selector && !check.doctype) {
      errors.push(`${label}: DOM check "${check.label}" must define either selector or doctype.`);
    }
  }
}

function validateExercise(
  exercise: ExerciseSource,
  courseDir: string,
  lessonFixtureIds: Set<string>,
  lessonLabel: string,
  errors: string[],
): void {
  const label = `${lessonLabel} -> exercise "${exercise.id}"`;
  const exerciseFixtureIds = validateFixtureRefs(exercise.fixtures, courseDir, label, errors);
  const availableFixtureIds = new Set([...lessonFixtureIds, ...exerciseFixtureIds]);

  switch (exercise.type) {
    case "multiple-choice": {
      const optionIds = new Set<string>();
      let correctCount = 0;
      for (const option of exercise.options) {
        if (optionIds.has(option.id)) {
          errors.push(`${label}: duplicate option id "${option.id}".`);
        }
        optionIds.add(option.id);
        if (option.correct) {
          correctCount += 1;
        }
      }
      if (correctCount !== 1) {
        errors.push(
          `${label}: multiple-choice must have exactly 1 correct option (found ${String(correctCount)}).`,
        );
      }
      break;
    }
    case "text-completion": {
      const blanks = countOccurrences(exercise.content, "{{blank}}");
      if (blanks !== 1) {
        errors.push(
          `${label}: text-completion content must contain exactly one {{blank}} marker (found ${String(blanks)}).`,
        );
      }
      break;
    }
    case "code-completion": {
      const blanks = countOccurrences(exercise.code, "{{blank}}");
      if (blanks !== 1) {
        errors.push(
          `${label}: code-completion code must contain exactly one {{blank}} marker (found ${String(blanks)}).`,
        );
      }
      if (exercise.sqlCheck) {
        validateSqlCheck(exercise.sqlCheck, availableFixtureIds, label, errors);
      } else if (exercise.fixture !== undefined) {
        const parsed = v.safeParse(v.array(CssScenarioSchema), exercise.expected);
        if (!parsed.success) {
          errors.push(
            `${label}: CSS code-completion must define expected as an array of CSS scenarios.`,
          );
        } else {
          validateCssScenarios(parsed.output, label, errors);
        }
      } else if (exercise.parseMode !== undefined) {
        const parsed = v.safeParse(v.array(DomCheckSpecSchema), exercise.expected);
        if (!parsed.success) {
          errors.push(
            `${label}: DOM code-completion must define expected as an array of DOM checks.`,
          );
        } else {
          validateDomChecks(parsed.output, label, errors);
        }
      } else if (exercise.expected === undefined) {
        errors.push(`${label}: code-completion must define expected or sqlCheck.`);
      }
      break;
    }
    case "code-writing": {
      if (exercise.sqlCheck) {
        validateSqlCheck(exercise.sqlCheck, availableFixtureIds, label, errors);
      } else if (exercise.fixture !== undefined) {
        const parsed = v.safeParse(v.array(CssScenarioSchema), exercise.tests);
        if (!parsed.success) {
          errors.push(`${label}: CSS code-writing must define tests as an array of CSS scenarios.`);
        } else {
          validateCssScenarios(parsed.output, label, errors);
        }
      } else if (exercise.parseMode !== undefined) {
        const parsed = v.safeParse(v.array(DomCheckSpecSchema), exercise.tests);
        if (!parsed.success) {
          errors.push(`${label}: DOM code-writing must define tests as an array of DOM checks.`);
        } else {
          validateDomChecks(parsed.output, label, errors);
        }
      } else {
        if (!exercise.functionName || !exercise.tests) {
          errors.push(
            `${label}: non-SQL/DOM code-writing exercise must define functionName and tests.`,
          );
          break;
        }
        for (const testCase of exercise.tests) {
          if (!("args" in testCase)) {
            errors.push(
              `${label}: function code-writing test "${testCase.label}" must define args.`,
            );
            continue;
          }
          const hasExpected = testCase.expected !== undefined;
          const hasError = testCase.expectedError !== undefined;
          if (!hasExpected && !hasError) {
            errors.push(
              `${label}: test "${testCase.label}" must define either expected or expectedError.`,
            );
          }
          if (hasExpected && hasError) {
            errors.push(
              `${label}: test "${testCase.label}" cannot define both expected and expectedError.`,
            );
          }
        }
      }
      break;
    }
  }
}

function detectDependencyCycles(
  graph: Map<string, string[]>,
  scopeLabel: string,
  errors: string[],
): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function dfs(node: string, trail: string[]): void {
    if (visited.has(node)) {
      return;
    }
    if (visiting.has(node)) {
      errors.push(`${scopeLabel}: prerequisite cycle detected (${[...trail, node].join(" -> ")}).`);
      return;
    }
    visiting.add(node);
    for (const dep of graph.get(node) ?? []) {
      if (graph.has(dep)) {
        dfs(dep, [...trail, node]);
      }
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of graph.keys()) {
    dfs(node, []);
  }
}

export function validateLoadedCourses(courses: LoadedCourse[]): string[] {
  const errors: string[] = [];
  const courseIds = new Set<string>();
  const courseGraph = new Map<string, string[]>();

  for (const loaded of courses) {
    const { manifest } = loaded;
    if (courseIds.has(manifest.id)) {
      errors.push(`Duplicate course id "${manifest.id}".`);
    }
    courseIds.add(manifest.id);
    courseGraph.set(manifest.id, manifest.prerequisites);
  }

  for (const loaded of courses) {
    const { manifest } = loaded;
    for (const prereq of manifest.prerequisites) {
      if (prereq === manifest.id) {
        errors.push(`Course "${manifest.id}" cannot require itself.`);
      } else if (!courseIds.has(prereq)) {
        errors.push(`Course "${manifest.id}" requires unknown course "${prereq}".`);
      }
    }
  }
  detectDependencyCycles(courseGraph, "Courses", errors);

  const globalExerciseIds = new Set<string>();

  for (const loaded of courses) {
    const { courseDir, manifest, modules } = loaded;
    const moduleIds = new Set<string>();
    const lessonIds = new Set<string>();
    const lessonGraph = new Map<string, string[]>();

    for (const [index, modEntry] of manifest.modules.entries()) {
      const modWrapper = modules[index];
      if (!modWrapper) {
        errors.push(`Course "${manifest.id}": missing loaded module for "${modEntry.id}".`);
        continue;
      }
      const mod = modWrapper.data;
      if (moduleIds.has(mod.id)) {
        errors.push(`Course "${manifest.id}": duplicate module id "${mod.id}".`);
      }
      moduleIds.add(mod.id);

      if (mod.id !== modEntry.id) {
        errors.push(
          `Course "${manifest.id}": manifest module id "${modEntry.id}" does not match module file id "${mod.id}".`,
        );
      }
      if (mod.title !== modEntry.title) {
        errors.push(
          `Course "${manifest.id}": manifest module title "${modEntry.title}" does not match "${mod.title}".`,
        );
      }
      if (mod.lessons.length !== modEntry.lessonCount) {
        errors.push(
          `Course "${manifest.id}" -> module "${mod.id}": manifest lessonCount (${String(modEntry.lessonCount)}) does not match actual lessons (${String(mod.lessons.length)}).`,
        );
      }
      const actualExerciseCount = mod.lessons.reduce(
        (sum, lesson) => sum + lesson.exercises.length,
        0,
      );
      if (actualExerciseCount !== modEntry.exerciseCount) {
        errors.push(
          `Course "${manifest.id}" -> module "${mod.id}": manifest exerciseCount (${String(modEntry.exerciseCount)}) does not match actual exercises (${String(actualExerciseCount)}).`,
        );
      }

      const positions = new Set<number>();
      for (const lesson of mod.lessons) {
        const lessonLabel = `Course "${manifest.id}" -> module "${mod.id}" -> lesson "${lesson.id}"`;
        if (lessonIds.has(lesson.id)) {
          errors.push(`${lessonLabel}: duplicate lesson id.`);
        }
        lessonIds.add(lesson.id);
        lessonGraph.set(lesson.id, lesson.requires);

        if (positions.has(lesson.position)) {
          errors.push(
            `${lessonLabel}: duplicate lesson position ${String(lesson.position)} in module.`,
          );
        }
        positions.add(lesson.position);

        if (lesson.explanationFile !== undefined) {
          const explanationFullPath = resolve(courseDir, lesson.explanationFile);
          if (!isInsideDir(courseDir, explanationFullPath)) {
            errors.push(
              `${lessonLabel}: explanationFile "${lesson.explanationFile}" escapes course directory.`,
            );
          } else if (!existsSync(explanationFullPath)) {
            errors.push(
              `${lessonLabel}: explanationFile "${lesson.explanationFile}" does not exist.`,
            );
          }
        }

        const lessonFixtureIds = validateFixtureRefs(
          lesson.fixtures,
          courseDir,
          lessonLabel,
          errors,
        );

        let practiceStepCount = 0;
        for (const exercise of lesson.exercises) {
          if (globalExerciseIds.has(exercise.id)) {
            errors.push(`${lessonLabel}: duplicate exercise id "${exercise.id}".`);
          }
          globalExerciseIds.add(exercise.id);

          if (exercise.gradingScope !== "server-checkpoint") {
            practiceStepCount += 1;
          }
          validateExercise(exercise, courseDir, lessonFixtureIds, lessonLabel, errors);
        }

        if (practiceStepCount === 0) {
          errors.push(
            `${lessonLabel}: lesson must include at least one guest-completable practice exercise.`,
          );
        }
      }
    }

    for (const [lessonId, requires] of lessonGraph.entries()) {
      for (const prereq of requires) {
        if (prereq === lessonId) {
          errors.push(`Course "${manifest.id}" -> lesson "${lessonId}" cannot require itself.`);
        } else if (!lessonIds.has(prereq)) {
          errors.push(
            `Course "${manifest.id}" -> lesson "${lessonId}" requires unknown lesson "${prereq}".`,
          );
        }
      }
    }
    detectDependencyCycles(lessonGraph, `Course "${manifest.id}"`, errors);
  }

  return errors;
}
