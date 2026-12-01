import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { afterEach, describe, expect, test } from "vitest";
import { buildCourses } from "./build";

const currentDir = dirname(fileURLToPath(import.meta.url));
const rewriteRoot = resolve(currentDir, "../../..");
const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cappyo-content-build-"));
  tempDirs.push(dir);
  return dir;
}

function evalJs(code: string): unknown {
  return vm.runInNewContext(code);
}

function callJsFunction(code: string, functionName: string, args: unknown[]): unknown {
  const resolved: unknown = vm.runInNewContext(`${code}\n;${functionName};`);
  if (typeof resolved !== "function") {
    throw new TypeError(`Expected function ${functionName}`);
  }
  return Reflect.apply(resolved, undefined, args);
}

function writeFixtureCourse(
  rootDir: string,
  options: {
    courseJson: Record<string, unknown>;
    moduleJson: Record<string, unknown>;
    markdown?: string;
  },
): void {
  const courseDir = join(rootDir, "courses/sample");
  mkdirSync(join(courseDir, "modules"), { recursive: true });
  mkdirSync(join(courseDir, "lessons"), { recursive: true });
  writeFileSync(join(courseDir, "course.json"), JSON.stringify(options.courseJson, null, 2));
  writeFileSync(
    join(courseDir, "modules/01-sample.json"),
    JSON.stringify(options.moduleJson, null, 2),
  );
  if (options.markdown !== undefined) {
    writeFileSync(join(courseDir, "lessons/sample-01.md"), options.markdown);
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Cappyo content build pipeline", () => {
  test("builds the first JavaScript lesson into catalog and separately loadable lesson with Shiki highlights", async () => {
    const outRoot = createTempDir();
    const publicOutDir = join(outRoot, "public");
    const privateOutDir = join(outRoot, "private");

    const result = await buildCourses({
      contentDir: resolve(rewriteRoot, "content"),
      publicOutDir,
      privateOutDir,
    });

    const catalogPath = join(publicOutDir, "catalog.json");
    expect(existsSync(catalogPath)).toBe(true);
    expect(JSON.parse(readFileSync(catalogPath, "utf8"))).toEqual(result.catalog);

    const jsCourse = result.catalog.courses.find((course) => course.id === "javascript");
    const sqlCourse = result.catalog.courses.find((course) => course.id === "sql");
    const htmlCourse = result.catalog.courses.find((course) => course.id === "html");
    const cssCourse = result.catalog.courses.find((course) => course.id === "css");
    const pythonCourse = result.catalog.courses.find((course) => course.id === "python");
    expect(result.catalog.courses).toHaveLength(5);
    expect(pythonCourse?.id).toBe("python");
    expect(pythonCourse?.runner.id).toBe("pyodide");
    expect(pythonCourse?.modules).toHaveLength(5);
    expect(pythonCourse?.modules.reduce((sum, mod) => sum + mod.lessonCount, 0)).toBe(29);
    expect(pythonCourse?.modules.reduce((sum, mod) => sum + mod.exerciseCount, 0)).toBe(116);
    const pythonLessons = result.lessonFiles.filter(
      (entry) => entry.document.courseId === "python",
    );
    expect(pythonLessons).toHaveLength(29);
    const pythonWritingTests = pythonLessons.reduce(
      (sum, entry) =>
        sum +
        entry.document.exercises.reduce(
          (exSum, ex) => exSum + (ex.type === "code-writing" ? (ex.tests?.length ?? 0) : 0),
          0,
        ),
      0,
    );
    expect(pythonWritingTests).toBe(121);
    expect(cssCourse?.id).toBe("css");
    expect(cssCourse?.runner.id).toBe("css-dom");
    expect(cssCourse?.modules).toHaveLength(5);
    expect(cssCourse?.modules.reduce((sum, mod) => sum + mod.lessonCount, 0)).toBe(29);
    expect(cssCourse?.modules.reduce((sum, mod) => sum + mod.exerciseCount, 0)).toBe(116);
    const cssLessons = result.lessonFiles.filter((entry) => entry.document.courseId === "css");
    expect(cssLessons).toHaveLength(29);
    let cssScenarioCount = 0;
    let cssCheckCount = 0;
    for (const entry of cssLessons) {
      for (const ex of entry.document.exercises) {
        if (ex.type === "code-completion" && ex.practiceCheck?.cssScenarios) {
          cssScenarioCount += ex.practiceCheck.cssScenarios.length;
          cssCheckCount += ex.practiceCheck.cssScenarios.reduce(
            (sum, scenario) => sum + scenario.checks.length,
            0,
          );
        } else if (ex.type === "code-writing" && ex.cssScenarios) {
          cssScenarioCount += ex.cssScenarios.length;
          cssCheckCount += ex.cssScenarios.reduce(
            (sum, scenario) => sum + scenario.checks.length,
            0,
          );
        }
      }
    }
    expect(cssScenarioCount).toBe(89);
    expect(cssCheckCount).toBe(172);
    expect(htmlCourse?.id).toBe("html");
    expect(htmlCourse?.runner.id).toBe("dom");
    expect(htmlCourse?.modules).toHaveLength(5);
    expect(htmlCourse?.modules.reduce((sum, mod) => sum + mod.lessonCount, 0)).toBe(29);
    expect(htmlCourse?.modules.reduce((sum, mod) => sum + mod.exerciseCount, 0)).toBe(116);
    expect(existsSync(join(publicOutDir, "courses/html/fixtures/mapa-480.png"))).toBe(true);
    expect(existsSync(join(publicOutDir, "courses/html/fixtures/mapa-960.png"))).toBe(true);
    expect(existsSync(join(publicOutDir, "courses/html/fixtures/ondas.png"))).toBe(true);
    expect(existsSync(join(publicOutDir, "courses/html/fixtures/roteiro.txt"))).toBe(true);
    expect(jsCourse?.id).toBe("javascript");
    expect(jsCourse?.version).toBe(1);
    expect(jsCourse?.runner.id).toBe("quickjs");
    expect(jsCourse?.modules).toHaveLength(5);
    expect(jsCourse?.modules.reduce((sum, mod) => sum + mod.lessonCount, 0)).toBe(29);
    expect(jsCourse?.modules.reduce((sum, mod) => sum + mod.exerciseCount, 0)).toBe(116);
    expect(jsCourse?.modules[1]?.lessons[0]?.id).toBe("js-controle-01");
    expect(jsCourse?.modules[1]?.lessons[0]?.requires).toEqual(["js-fundamentos-05"]);
    expect(jsCourse?.modules[0]?.lessons[0]?.id).toBe("js-fundamentos-01");
    expect(jsCourse?.modules[0]?.lessons[0]?.assetPath).toBe(
      "courses/javascript/lessons/js-fundamentos-01.v1.json",
    );
    expect(jsCourse?.modules[0]?.lessons[0]?.exerciseCount).toBe(4);
    expect(jsCourse?.modules[0]?.lessons[0]?.hasServerCheckpoint).toBe(true);

    const asyncLesson = result.lessonFiles.find(
      (entry) => entry.document.id === "js-aplicado-05",
    )?.document;
    expect(asyncLesson?.explanationHtml).toContain("Objetivo da lição");
    const asyncCodeCompletion = asyncLesson?.exercises.find(
      (ex) => ex.id === "js-aplicado-05-code",
    );
    expect(asyncCodeCompletion?.type === "code-completion" && asyncCodeCompletion.async).toBe(true);

    const preserveInputLesson = result.lessonFiles.find(
      (entry) => entry.document.id === "js-colecoes-02",
    )?.document;
    const preserveInputWriting = preserveInputLesson?.exercises.find(
      (ex) => ex.id === "js-colecoes-02-writing",
    );
    expect(
      preserveInputWriting?.type === "code-writing" &&
        preserveInputWriting.tests?.every((tc) => tc.preserveInput && tc.returnsNewReference),
    ).toBe(true);

    expect(sqlCourse?.id).toBe("sql");
    expect(sqlCourse?.runner.id).toBe("sqljs");
    expect(sqlCourse?.modules).toHaveLength(5);
    expect(sqlCourse?.modules.reduce((sum, mod) => sum + mod.lessonCount, 0)).toBe(29);
    expect(sqlCourse?.modules.reduce((sum, mod) => sum + mod.exerciseCount, 0)).toBe(116);
    expect(sqlCourse?.modules[0]?.lessons[0]?.id).toBe("sql-intro-01");
    expect(sqlCourse?.modules[1]?.lessons[0]?.id).toBe("dml-01");
    expect(sqlCourse?.modules[1]?.lessons[0]?.requires).toEqual(["sql-intro-05"]);
    expect(existsSync(join(publicOutDir, "courses/sql/fixtures/practice-db-practice-db.sql"))).toBe(
      true,
    );
    expect(
      existsSync(
        join(publicOutDir, "courses/sql/fixtures/empty-stock-products-empty-stock-products.sql"),
      ),
    ).toBe(true);

    const txLesson = result.lessonFiles.find((entry) => entry.document.id === "dml-04")?.document;
    const txWriting = txLesson?.exercises.find((ex) => ex.id === "dml-04-writing");
    expect(
      txWriting?.type === "code-writing" &&
        txWriting.sqlCheck?.compareDatabaseState === true &&
        txWriting.sqlCheck?.requireExplicitTransaction === true,
    ).toBe(true);

    const joinLesson = result.lessonFiles.find(
      (entry) => entry.document.id === "join-04",
    )?.document;
    const joinWriting = joinLesson?.exercises.find((ex) => ex.id === "join-04-writing");
    expect(
      joinWriting?.type === "code-writing" &&
        joinWriting.sqlCheck?.expectedResult?.flexibleAliases?.includes("order_count") &&
        joinWriting.sqlCheck?.expectedResult?.orderBy?.[0]?.direction === "DESC",
    ).toBe(true);

    const lessonEntry = result.lessonFiles.find(
      (entry) => entry.document.id === "js-fundamentos-01",
    );
    const lessonPath = join(publicOutDir, lessonEntry?.assetPath ?? "");
    expect(existsSync(lessonPath)).toBe(true);
    expect(JSON.parse(readFileSync(lessonPath, "utf8"))).toEqual(lessonEntry?.document);

    const lesson = lessonEntry?.document;
    expect(lesson?.id).toBe("js-fundamentos-01");
    expect(lesson?.version).toBe(1);
    expect(lesson?.explanationHtml).toContain('class="shiki');
    expect(lesson?.explanationHtml).toContain('role="region"');
    expect(lesson?.explanationHtml).toContain('tabindex="0"');
    expect(lesson?.exercises.map((ex) => ex.id)).toEqual([
      "js-fundamentos-01-choice",
      "js-fundamentos-01-text",
      "js-fundamentos-01-code",
      "js-fundamentos-01-writing",
      "js-fundamentos-01-checkpoint",
    ]);

    const checkpoint = lesson?.exercises[4];
    expect(checkpoint?.type).toBe("multiple-choice");
    expect(checkpoint?.gradingScope).toBe("server-checkpoint");
    expect(checkpoint?.version).toBe(2);
    if (checkpoint?.type === "multiple-choice") {
      expect(checkpoint.practiceCheck).toBeUndefined();
      expect(checkpoint.workedSolution).toBeUndefined();
      expect(checkpoint.options.every((opt) => !("correct" in opt))).toBe(true);
    }

    const choice = lesson?.exercises[0];
    expect(choice?.type).toBe("multiple-choice");
    if (choice?.type === "multiple-choice") {
      expect(choice.practiceCheck?.correctOptionId).toBe("b");
      expect(choice.workedSolution?.answer).toBe("let");
      expect("correct" in (choice.options[0] ?? {})).toBe(false);
    }

    const codeCompletion = lesson?.exercises[2];
    expect(codeCompletion?.type).toBe("code-completion");
    if (codeCompletion?.type === "code-completion") {
      expect(codeCompletion.highlightedTemplateHtml).toContain('class="shiki');
      expect(codeCompletion.workedSolution?.highlightedCodeHtml).toContain('class="shiki');
      const solvedCode = codeCompletion.code.replace(
        "{{blank}}",
        codeCompletion.workedSolution?.answer ?? "",
      );
      expect(evalJs(solvedCode)).toBe(codeCompletion.practiceCheck?.expected);
      const wrongCode = codeCompletion.code.replace("{{blank}}", "-");
      expect(evalJs(wrongCode)).not.toBe(codeCompletion.practiceCheck?.expected);
    }

    const writing = lesson?.exercises[3];
    expect(writing?.type).toBe("code-writing");
    if (writing?.type === "code-writing") {
      expect(writing.functionName).toBe("lugaresLivres");
      expect(writing.tests?.length).toBeGreaterThan(0);
      const solutionCode = writing.workedSolution?.code ?? "";
      if (writing.functionName && writing.tests) {
        for (const testCase of writing.tests) {
          expect(callJsFunction(solutionCode, writing.functionName, testCase.args)).toBe(
            testCase.expected,
          );

          if (testCase.args[1] !== 0) {
            expect(
              callJsFunction(
                "function lugaresLivres(total, reservas) { return total + reservas; }",
                writing.functionName,
                testCase.args,
              ),
            ).not.toBe(testCase.expected);
          }
        }
      }
    }

    const manifestPath = join(privateOutDir, "manifest.json");
    expect(JSON.parse(readFileSync(manifestPath, "utf8"))).toEqual(result.privateManifest);
    expect(result.privateManifest.publicAssetsExcludePrivateGrading).toBe(true);
    expect(result.privateManifest.bundles).toHaveLength(1);
    expect(result.privateBundles).toHaveLength(1);
    expect(result.privateBundles[0]?.bundle.rules[0]).toMatchObject({
      exerciseId: "js-fundamentos-01-checkpoint",
      version: 2,
      type: "multiple-choice",
      correctOptionId: "b",
    });
  });

  test("separates server-checkpoint answers into private grading bundle without leaking into public JSON", async () => {
    const rootDir = createTempDir();
    const contentDir = join(rootDir, "content");
    const publicOutDir = join(rootDir, "public");
    const privateOutDir = join(rootDir, "private");

    writeFixtureCourse(contentDir, {
      courseJson: {
        schemaVersion: 1,
        id: "sample",
        title: "Sample",
        description: "Sample course",
        locale: "pt-BR",
        language: "javascript",
        version: 1,
        mode: "verified",
        prerequisites: [],
        runner: {
          id: "quickjs",
          package: "quickjs-emscripten",
          version: "0.32.0",
        },
        modules: [
          {
            id: "mod-1",
            title: "Module 1",
            level: "iniciante",
            file: "modules/01-sample.json",
            lessonCount: 1,
            exerciseCount: 2,
          },
        ],
      },
      moduleJson: {
        id: "mod-1",
        title: "Module 1",
        level: "iniciante",
        description: "Desc",
        lessons: [
          {
            id: "sample-01",
            version: 1,
            position: 1,
            title: "Lesson 1",
            objective: "Learn",
            skills: ["basics"],
            kind: "lesson",
            requires: [],
            explanationFile: "lessons/sample-01.md",
            exercises: [
              {
                id: "sample-01-practice",
                version: 1,
                type: "text-completion",
                title: "Practice",
                question: "Fill blank",
                content: "{{blank}} x = 1",
                answer: "const",
                explanation: "Use const",
              },
              {
                id: "sample-01-checkpoint",
                version: 1,
                gradingScope: "server-checkpoint",
                type: "text-completion",
                title: "Verified checkpoint",
                question: "Secret keyword",
                content: "{{blank}} secret = 42",
                answer: "SECRET_SERVER_TOKEN_42",
                explanation: "Private explanation",
              },
            ],
          },
        ],
      },
      markdown: "## Intro\n\nTexto da lição.\n",
    });

    const result = await buildCourses({
      contentDir,
      publicOutDir,
      privateOutDir,
    });

    const publicLessonRaw = readFileSync(
      join(publicOutDir, "courses/sample/lessons/sample-01.v1.json"),
      "utf8",
    );
    expect(publicLessonRaw).not.toContain("SECRET_SERVER_TOKEN_42");
    expect(publicLessonRaw).not.toContain("Private explanation");

    const checkpoint = result.lessonFiles[0]?.document.exercises[1];
    expect(checkpoint?.gradingScope).toBe("server-checkpoint");
    expect(checkpoint?.workedSolution).toBeUndefined();
    if (checkpoint?.type === "text-completion") {
      expect(checkpoint.practiceCheck).toBeUndefined();
    }

    expect(result.privateManifest.bundles).toHaveLength(1);
    const privateBundleEntry = result.privateBundles[0];
    expect(
      JSON.parse(readFileSync(join(privateOutDir, privateBundleEntry?.file ?? ""), "utf8")),
    ).toEqual(privateBundleEntry?.bundle);
    expect(privateBundleEntry?.bundle.rules).toHaveLength(1);
    expect(privateBundleEntry?.bundle.rules[0]).toMatchObject({
      exerciseId: "sample-01-checkpoint",
      version: 1,
      type: "text-completion",
      answer: "SECRET_SERVER_TOKEN_42",
    });
  });

  test("rejects broken prerequisites, invalid blank counts, multiple correct answers, missing files, and overlapping output dirs", async () => {
    const rootDir = createTempDir();
    const contentDir = join(rootDir, "content");

    writeFixtureCourse(contentDir, {
      courseJson: {
        schemaVersion: 1,
        id: "sample",
        title: "Sample",
        description: "Sample course",
        locale: "pt-BR",
        language: "javascript",
        version: 1,
        mode: "practice",
        prerequisites: [],
        runner: {
          id: "quickjs",
          package: "quickjs-emscripten",
          version: "0.32.0",
        },
        modules: [
          {
            id: "mod-1",
            title: "Module 1",
            level: "iniciante",
            file: "modules/01-sample.json",
            lessonCount: 1,
            exerciseCount: 2,
          },
        ],
      },
      moduleJson: {
        id: "mod-1",
        title: "Module 1",
        level: "iniciante",
        description: "Desc",
        lessons: [
          {
            id: "sample-01",
            version: 1,
            position: 1,
            title: "Lesson 1",
            objective: "Learn",
            skills: ["basics"],
            kind: "lesson",
            requires: ["missing-lesson"],
            explanationFile: "lessons/missing.md",
            fixtures: [{ id: "seed", path: "fixtures/missing.sql" }],
            exercises: [
              {
                id: "dup-id",
                version: 1,
                type: "multiple-choice",
                title: "Bad choice",
                question: "Pick one",
                options: [
                  { id: "a", label: "A", value: "a", correct: true },
                  { id: "b", label: "B", value: "b", correct: true },
                ],
                explanation: "Two correct options should fail",
              },
              {
                id: "dup-id",
                version: 1,
                type: "text-completion",
                title: "Bad blanks",
                question: "Fill",
                content: "{{blank}} and {{blank}}",
                answer: "const",
                explanation: "Two blanks should fail",
              },
            ],
          },
        ],
      },
    });

    await expect(
      buildCourses({
        contentDir,
        publicOutDir: join(rootDir, "public"),
        privateOutDir: join(rootDir, "private"),
        checkOnly: true,
      }),
    ).rejects.toThrow(
      /duplicate exercise id|exactly 1 correct option|exactly one \{\{blank\}\}|missing-lesson|does not exist/i,
    );

    await expect(
      buildCourses({
        contentDir: resolve(rewriteRoot, "content"),
        publicOutDir: join(rootDir, "public"),
        privateOutDir: join(rootDir, "public/private"),
      }),
    ).rejects.toThrow(/Asset boundary violation/);
  });
});
