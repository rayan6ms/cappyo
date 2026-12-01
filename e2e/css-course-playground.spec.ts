import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

interface CssScenarioEntry {
  label: string;
  checks: Array<Record<string, unknown>>;
  viewport?: { width: number; height: number };
  media?: { colorScheme?: "light" | "dark"; reducedMotion?: "no-preference" | "reduce" };
  interactions?: Array<{ action: "tab" | "hover" | "click"; selector?: string }>;
}

interface BuiltCssExercise {
  id: string;
  type: string;
  code?: string;
  initialCode?: string;
  cssFixture?: { html: string; css?: string };
  cssScenarios?: CssScenarioEntry[];
  practiceCheck?: { cssScenarios?: CssScenarioEntry[] };
  workedSolution?: { answer?: string; code?: string };
}

interface BuiltLesson {
  exercises: BuiltCssExercise[];
}

interface BuiltCatalog {
  courses: Array<{
    id: string;
    modules: Array<{
      lessons: Array<{ assetPath: string }>;
    }>;
  }>;
}

interface CssEvalCaseInput {
  exerciseId: string;
  fixture: { html: string; css?: string };
  scenarios: CssScenarioEntry[];
  solutionCss: string;
  initialCss: string;
}

interface CssEvalFailure {
  exerciseId: string;
  phase: "solution-should-pass" | "initial-should-fail";
  failedCases: Array<{ label: string; error?: string; actual?: unknown; expected?: unknown }>;
}

function readJsonRecord(filePath: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`Expected JSON object in ${filePath}`);
  }
  return Object.fromEntries(Object.entries(parsed));
}

function isBuiltCatalog(value: unknown): value is BuiltCatalog {
  return (
    typeof value === "object" &&
    value !== null &&
    "courses" in value &&
    Array.isArray((value as { courses?: unknown }).courses)
  );
}

function isBuiltLesson(value: unknown): value is BuiltLesson {
  return (
    typeof value === "object" &&
    value !== null &&
    "exercises" in value &&
    Array.isArray((value as { exercises?: unknown }).exercises)
  );
}

function loadAllCssCodeExercises(): {
  totalLessons: number;
  totalExercises: number;
  totalScenarios: number;
  totalChecks: number;
  cases: CssEvalCaseInput[];
} {
  const publicContentDir = resolve(process.cwd(), "apps/web/public/content");
  const catalogRaw = readJsonRecord(resolve(publicContentDir, "catalog.json"));
  if (!isBuiltCatalog(catalogRaw)) {
    throw new Error("Invalid catalog.json format");
  }
  const cssCourse = catalogRaw.courses.find((course) => course.id === "css");
  if (!cssCourse) {
    throw new Error("CSS course missing from catalog.json");
  }

  let totalLessons = 0;
  let totalExercises = 0;
  let totalScenarios = 0;
  let totalChecks = 0;
  const cases: CssEvalCaseInput[] = [];

  for (const mod of cssCourse.modules) {
    for (const lessonSummary of mod.lessons) {
      const lessonRaw = readJsonRecord(resolve(publicContentDir, lessonSummary.assetPath));
      if (!isBuiltLesson(lessonRaw)) {
        throw new Error(`Invalid lesson format: ${lessonSummary.assetPath}`);
      }
      const lesson = lessonRaw;
      totalLessons += 1;

      for (const ex of lesson.exercises) {
        totalExercises += 1;
        if (ex.type === "code-completion") {
          const scenarios = ex.practiceCheck?.cssScenarios;
          if (!scenarios || !ex.cssFixture || typeof ex.code !== "string") {
            throw new Error(`Missing cssFixture/cssScenarios on ${ex.id}`);
          }
          totalScenarios += scenarios.length;
          totalChecks += scenarios.reduce((sum, s) => sum + s.checks.length, 0);
          cases.push({
            exerciseId: ex.id,
            fixture: ex.cssFixture,
            scenarios,
            solutionCss: ex.code.replace("{{blank}}", ex.workedSolution?.answer ?? ""),
            initialCss: ex.code.replace("{{blank}}", "/* errado */"),
          });
        } else if (ex.type === "code-writing") {
          if (!ex.cssScenarios || !ex.cssFixture || typeof ex.initialCode !== "string") {
            throw new Error(`Missing cssFixture/cssScenarios on ${ex.id}`);
          }
          totalScenarios += ex.cssScenarios.length;
          totalChecks += ex.cssScenarios.reduce((sum, s) => sum + s.checks.length, 0);
          cases.push({
            exerciseId: ex.id,
            fixture: ex.cssFixture,
            scenarios: ex.cssScenarios,
            solutionCss: ex.workedSolution?.code ?? "",
            initialCss: ex.initialCode,
          });
        }
      }
    }
  }

  return { totalLessons, totalExercises, totalScenarios, totalChecks, cases };
}

const CAPSTONE_CSS_SOLUTION = `:root {
  color-scheme: light dark;
  --fundo: #f8fafc;
  --texto: #172554;
  --anel: #1d4ed8;
}
@media (prefers-color-scheme: dark) {
  :root { --fundo: #111827; --texto: #f8fafc; --anel: #fbbf24; }
}
.clube { background-color: var(--fundo); color: var(--texto); }
.trilha {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
}
.acao { background-color: #115e59; color: #ffffff; }
.acao:focus-visible { outline: 3px solid var(--anel); outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) {
  .acao { transition: translate 160ms ease-out; }
  .acao:hover { translate: 0 -4px; }
}`;

test.describe("CSS course bank, computed-style/layout grading, and isolated preview", () => {
  test("verifies ALL 58 CSS code exercises (89 scenarios, 172 checks) pass reference solutions and reject initial/empty CSS in real Chromium", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    const bank = loadAllCssCodeExercises();
    expect(bank.totalLessons).toBe(29);
    expect(bank.totalExercises).toBe(116);
    expect(bank.cases).toHaveLength(58);
    expect(bank.totalScenarios).toBe(89);
    expect(bank.totalChecks).toBe(172);

    await page.goto("/cursos/css/licoes/css-fundamentos-01");
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const iframe = page.getByTestId("html-preview-iframe");
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("src", "http://127.0.0.1:8791/sandbox.html");

    // Wait briefly for the sandbox handshake and then run every exercise directly against the isolated sandbox
    const failures = await page.evaluate(async (cases: CssEvalCaseInput[]) => {
      const iframeEl = document.querySelector<HTMLIFrameElement>(
        'iframe[data-testid="html-preview-iframe"]',
      );
      if (!iframeEl?.contentWindow) {
        throw new Error("Isolated playground iframe not found");
      }
      const targetWin = iframeEl.contentWindow;
      const origin = "http://127.0.0.1:8791";

      function runCssInSandbox(
        requestId: string,
        fixture: { html: string; css?: string },
        css: string,
        scenarios: CssScenarioEntry[],
      ): Promise<{
        passed: boolean;
        caseResults: Array<{
          label: string;
          passed: boolean;
          error?: string;
          actual?: unknown;
          expected?: unknown;
        }>;
      }> {
        return new Promise((resolveRun, rejectRun) => {
          const timer = setTimeout(() => {
            window.removeEventListener("message", onMessage);
            rejectRun(new Error(`Timeout waiting for ${requestId}`));
          }, 8000);

          function onMessage(event: MessageEvent<unknown>): void {
            if (event.origin !== origin || event.source !== targetWin) {
              return;
            }
            const rawData = event.data;
            if (typeof rawData !== "object" || rawData === null) {
              return;
            }
            const entries = new Map(Object.entries(rawData));
            if (
              entries.get("type") !== "cappyo:css-result" ||
              entries.get("requestId") !== requestId
            ) {
              return;
            }
            clearTimeout(timer);
            window.removeEventListener("message", onMessage);
            const rawCaseResults = entries.get("caseResults");
            const caseResults: Array<{
              label: string;
              passed: boolean;
              error?: string;
              actual?: unknown;
              expected?: unknown;
            }> = [];
            if (Array.isArray(rawCaseResults)) {
              for (const item of rawCaseResults) {
                if (typeof item === "object" && item !== null) {
                  const rec = new Map(Object.entries(item));
                  const label = rec.get("label");
                  const passed = rec.get("passed");
                  const error = rec.get("error");
                  if (typeof label === "string" && typeof passed === "boolean") {
                    caseResults.push({
                      label,
                      passed,
                      ...(typeof error === "string" ? { error } : {}),
                      ...(rec.has("actual") ? { actual: rec.get("actual") } : {}),
                      ...(rec.has("expected") ? { expected: rec.get("expected") } : {}),
                    });
                  }
                }
              }
            }
            resolveRun({
              passed: entries.get("passed") === true,
              caseResults,
            });
          }

          window.addEventListener("message", onMessage);
          targetWin.postMessage(
            {
              type: "cappyo:css-run",
              requestId,
              courseId: "css",
              fixture,
              css,
              scenarios,
              colorScheme: "light",
              reducedMotion: "no-preference",
            },
            origin,
          );
        });
      }

      const foundFailures: CssEvalFailure[] = [];

      for (const item of cases) {
        const passOutcome = await runCssInSandbox(
          `pass-${item.exerciseId}`,
          item.fixture,
          item.solutionCss,
          item.scenarios,
        );
        if (!passOutcome.passed) {
          foundFailures.push({
            exerciseId: item.exerciseId,
            phase: "solution-should-pass",
            failedCases: passOutcome.caseResults
              .filter((c) => !c.passed)
              .map(({ label, error, actual, expected }) => ({
                label,
                ...(error !== undefined ? { error } : {}),
                ...(actual !== undefined ? { actual } : {}),
                ...(expected !== undefined ? { expected } : {}),
              })),
          });
        }

        const failOutcome = await runCssInSandbox(
          `fail-${item.exerciseId}`,
          item.fixture,
          item.initialCss,
          item.scenarios,
        );
        if (failOutcome.passed) {
          foundFailures.push({
            exerciseId: item.exerciseId,
            phase: "initial-should-fail",
            failedCases: [],
          });
        }
      }

      return foundFailures;
    }, bank.cases);

    expect(failures).toEqual([]);
  });

  test("distinguishes :focus-visible from :focus across keyboard Tab and pointer click in css-aplicado-02", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.goto("/cursos/css/licoes/css-aplicado-02");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();

    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();

    // Using :focus instead of :focus-visible must fail the pointer-click scenario
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(
      `.acao:focus { outline: 3px solid #1d4ed8; outline-offset: 3px; }\n.acao:hover { background-color: #1d4ed8; }`,
    );
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("Clique com o ponteiro");
    await expect(page.getByTestId("exercise-feedback")).toContainText("verificações passaram");

    // Switching to :focus-visible passes all 4 scenarios
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(
      `.acao:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 3px; }\n.acao:hover { background-color: #1d4ed8; }`,
    );
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Estilos CSS validados com sucesso!",
    );
  });

  test("verifies capstone responsive/dark/motion/focus scenarios, preview toolbar controls, HTML fixture disclosure, and axe", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.goto("/cursos/css/licoes/css-aplicado-06");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();

    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();

    // Verify CSS preview toolbar controls & read-only HTML fixture disclosure
    const controls = page.getByTestId("css-preview-controls");
    await expect(controls).toBeVisible();
    await controls.getByRole("button", { name: "360px" }).click();
    await expect(controls.getByRole("button", { name: "360px" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await controls.getByRole("button", { name: "Escuro" }).click();
    await expect(controls.getByRole("button", { name: "Escuro" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await controls.getByRole("button", { name: "Reduzido" }).click();
    await expect(controls.getByRole("button", { name: "Reduzido" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.getByText("Ver HTML base usado na prévia").click();
    await expect(page.getByTestId("html-preview-section")).toContainText('class="clube"');

    // Wrong CSS fails cleanly
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(".clube { color: red; }");
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("verificações passaram");

    // Full capstone CSS passes all 5 responsive/media/focus/motion scenarios
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(CAPSTONE_CSS_SOLUTION);
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Estilos CSS validados com sucesso!",
    );

    const axeResult = await new AxeBuilder({ page })
      .exclude('[data-testid="html-preview-iframe"]')
      .analyze();
    expect(axeResult.violations).toEqual([]);
  });

  test("Home card and CSS syllabus list all 5 modules without loading playground on Home, pass axe, and reflow on narrow mobile", async ({
    page,
  }) => {
    const requestedUrls: string[] = [];
    page.on("request", (request) => {
      requestedUrls.push(request.url());
    });
    await page.route("**/api/**", (route) => route.abort());

    await page.goto("/");
    await expect(page.getByTestId("course-card-css")).toContainText("5 módulos · 29 lições");
    expect(requestedUrls.some((url) => url.includes("127.0.0.1:8791"))).toBe(false);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/cursos/css");
    await expect(
      page.getByRole("heading", { level: 1, name: "CSS do zero à prática" }),
    ).toBeVisible();
    for (const moduleId of [
      "css-fundamentos",
      "css-caixas",
      "css-flexbox",
      "css-grid",
      "css-aplicado",
    ]) {
      await expect(page.getByTestId(`module-section-${moduleId}`)).toBeVisible();
    }

    const axeResult = await new AxeBuilder({ page }).analyze();
    expect(axeResult.violations).toEqual([]);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });
});
