import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

interface PyTestCase {
  label: string;
  args: unknown[];
  expected?: unknown;
  expectedError?: string;
  preserveInput?: boolean;
  returnsNewReference?: boolean;
}

interface BuiltPyExercise {
  id: string;
  type: string;
  code?: string;
  initialCode?: string;
  functionName?: string;
  tests?: PyTestCase[];
  practiceCheck?: { expected?: unknown };
  workedSolution?: { answer?: string; code?: string };
}

interface BuiltLesson {
  exercises: BuiltPyExercise[];
}

interface BuiltCatalog {
  courses: Array<{
    id: string;
    modules: Array<{
      lessons: Array<{ assetPath: string }>;
    }>;
  }>;
}

interface PyEvalCaseInput {
  exerciseId: string;
  kind: "code-completion" | "code-writing";
  solutionCode: string;
  initialCode: string;
  expected?: unknown;
  functionName?: string;
  tests?: PyTestCase[];
}

interface PyEvalFailure {
  exerciseId: string;
  phase: "solution-should-pass" | "initial-should-fail" | "wrong-should-fail";
  detail?: string;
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

function loadAllPythonCodeExercises(): {
  totalLessons: number;
  totalExercises: number;
  totalTests: number;
  cases: PyEvalCaseInput[];
} {
  const publicContentDir = resolve(process.cwd(), "apps/web/public/content");
  const catalogRaw = readJsonRecord(resolve(publicContentDir, "catalog.json"));
  if (!isBuiltCatalog(catalogRaw)) {
    throw new Error("Invalid catalog.json format");
  }
  const pyCourse = catalogRaw.courses.find((course) => course.id === "python");
  if (!pyCourse) {
    throw new Error("Python course missing from catalog.json");
  }

  let totalLessons = 0;
  let totalExercises = 0;
  let totalTests = 0;
  const cases: PyEvalCaseInput[] = [];

  for (const mod of pyCourse.modules) {
    for (const lessonSummary of mod.lessons) {
      const lessonRaw = readJsonRecord(resolve(publicContentDir, lessonSummary.assetPath));
      if (!isBuiltLesson(lessonRaw)) {
        throw new Error(`Invalid lesson format: ${lessonSummary.assetPath}`);
      }
      totalLessons += 1;

      for (const ex of lessonRaw.exercises) {
        totalExercises += 1;
        if (ex.type === "code-completion") {
          if (typeof ex.code !== "string" || !ex.practiceCheck) {
            throw new Error(`Missing code/practiceCheck on ${ex.id}`);
          }
          cases.push({
            exerciseId: ex.id,
            kind: "code-completion",
            solutionCode: ex.code.replace("{{blank}}", ex.workedSolution?.answer ?? ""),
            initialCode: ex.code.replace("{{blank}}", "None"),
            expected: ex.practiceCheck.expected,
          });
        } else if (ex.type === "code-writing") {
          if (
            typeof ex.initialCode !== "string" ||
            typeof ex.functionName !== "string" ||
            !ex.tests
          ) {
            throw new Error(`Missing initialCode/functionName/tests on ${ex.id}`);
          }
          totalTests += ex.tests.length;
          cases.push({
            exerciseId: ex.id,
            kind: "code-writing",
            solutionCode: ex.workedSolution?.code ?? "",
            initialCode: ex.initialCode,
            functionName: ex.functionName,
            tests: ex.tests,
          });
        }
      }
    }
  }

  return { totalLessons, totalExercises, totalTests, cases };
}

const CAPSTONE_PYTHON_SOLUTION = `import csv
from io import StringIO

def resumir_vendas(texto):
    totais = {}
    ignoradas = 0
    linhas = csv.DictReader(StringIO(texto, newline=""))

    for linha in linhas:
        banca = linha["banca"].strip()
        try:
            quantidade = int(linha["quantidade"])
            preco = int(linha["preco_centavos"])
        except ValueError:
            ignoradas += 1
            continue

        if not banca or quantidade < 0 or preco < 0:
            ignoradas += 1
            continue

        totais[banca] = totais.get(banca, 0) + quantidade * preco

    por_banca = [{"banca": banca, "centavos": total} for banca, total in totais.items()]
    por_banca = sorted(por_banca, key=lambda linha: (-linha["centavos"], linha["banca"]))
    return {
        "total_centavos": sum(totais.values()),
        "linhas_ignoradas": ignoradas,
        "por_banca": por_banca,
    }`;

test.describe("Python course bank, lazy isolated Pyodide Worker, CSP, interruption, and mobile startup", () => {
  test("loads Pyodide strictly on demand and verifies ALL 58 Python exercises (121 test cases) + negative checks in Pyodide 314.0.8", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const requestedUrls: string[] = [];
    let bridgeCsp = "";
    let workerCsp = "";

    page.on("request", (request) => {
      requestedUrls.push(request.url());
    });
    page.on("response", (response) => {
      if (response.url().includes("127.0.0.1:8791/python-bridge.html")) {
        bridgeCsp = response.headers()["content-security-policy"] ?? "";
      }
      if (response.url().includes("127.0.0.1:8791/python.worker.js")) {
        workerCsp = response.headers()["content-security-policy"] ?? "";
      }
    });
    await page.route("**/api/**", (route) => route.abort());

    const bank = loadAllPythonCodeExercises();
    expect(bank.totalLessons).toBe(29);
    expect(bank.totalExercises).toBe(116);
    expect(bank.cases).toHaveLength(58);
    expect(bank.totalTests).toBe(121);

    // 1. Opening Home and Python lesson must NOT load Pyodide or touch playground origin
    await page.goto("/");
    await expect(page.getByTestId("course-card-python")).toContainText("5 módulos · 29 lições");
    expect(requestedUrls.some((url) => url.includes("127.0.0.1:8791"))).toBe(false);

    await page.goto("/cursos/python/licoes/py-fundamentos-01");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: /^3\./ }).click();
    expect(requestedUrls.some((url) => url.includes("127.0.0.1:8791"))).toBe(false);
    expect(requestedUrls.some((url) => url.includes("pyodide"))).toBe(false);

    // 2. First execution boots Pyodide lazily on the isolated playground origin
    await page.getByLabel(/Trecho que substitui/i).fill("caixas");
    await page.getByRole("button", { name: "Executar e verificar" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Código executado com sucesso!",
      { timeout: 30_000 },
    );

    // Verify dedicated restrictive CSP on both bridge HTML and Worker script response
    expect(bridgeCsp).toContain("connect-src 'none'");
    expect(bridgeCsp).toContain("worker-src 'self'");
    expect(workerCsp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(workerCsp).toContain("connect-src 'self'");
    expect(workerCsp).not.toContain("'unsafe-eval'");

    // 3. Run ALL 58 Python exercises (solutions pass, initial/stubs fail) + strict contract negative checks
    const failures = await page.evaluate(async (cases: PyEvalCaseInput[]) => {
      const iframeEl = document.querySelector<HTMLIFrameElement>(
        'iframe[data-testid="python-bridge-iframe"]',
      );
      if (!iframeEl?.contentWindow) {
        throw new Error("Python bridge iframe not found");
      }
      const targetWin = iframeEl.contentWindow;
      const origin = "http://127.0.0.1:8791";

      function runPyInBridge(
        requestId: string,
        payload: {
          kind: "code-completion" | "code-writing";
          code: string;
          expected?: unknown;
          functionName?: string;
          tests?: PyTestCase[];
        },
      ): Promise<{ ok: boolean; passed: boolean; error?: string }> {
        return new Promise((resolveRun, rejectRun) => {
          const timer = setTimeout(() => {
            window.removeEventListener("message", onMessage);
            rejectRun(new Error(`Timeout waiting for ${requestId}`));
          }, 15_000);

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
              entries.get("type") !== "cappyo:py-result" ||
              entries.get("requestId") !== requestId
            ) {
              return;
            }
            clearTimeout(timer);
            window.removeEventListener("message", onMessage);
            const err = entries.get("error");
            resolveRun({
              ok: entries.get("ok") === true,
              passed: entries.get("passed") === true,
              ...(typeof err === "string" ? { error: err } : {}),
            });
          }

          window.addEventListener("message", onMessage);
          targetWin.postMessage(
            {
              type: "cappyo:py-run",
              requestId,
              timeoutMs: 5_000,
              payload,
            },
            origin,
          );
        });
      }

      const foundFailures: PyEvalFailure[] = [];

      for (const item of cases) {
        const passRes = await runPyInBridge(`pass-${item.exerciseId}`, {
          kind: item.kind,
          code: item.solutionCode,
          ...(item.expected !== undefined ? { expected: item.expected } : {}),
          ...(item.functionName !== undefined ? { functionName: item.functionName } : {}),
          ...(item.tests !== undefined ? { tests: item.tests } : {}),
        });
        if (!passRes.ok || !passRes.passed) {
          foundFailures.push({
            exerciseId: item.exerciseId,
            phase: "solution-should-pass",
            ...(passRes.error !== undefined ? { detail: passRes.error } : {}),
          });
        }

        const failRes = await runPyInBridge(`fail-${item.exerciseId}`, {
          kind: item.kind,
          code: item.initialCode,
          ...(item.expected !== undefined ? { expected: item.expected } : {}),
          ...(item.functionName !== undefined ? { functionName: item.functionName } : {}),
          ...(item.tests !== undefined ? { tests: item.tests } : {}),
        });
        if (failRes.passed) {
          foundFailures.push({
            exerciseId: item.exerciseId,
            phase: "initial-should-fail",
          });
        }
      }

      // Contract negative checks:
      // a) Strict Python type comparison: True != 1
      const boolVsInt = await runPyInBridge("neg-bool-vs-int", {
        kind: "code-completion",
        code: "True",
        expected: 1,
      });
      if (boolVsInt.passed) {
        foundFailures.push({
          exerciseId: "strict-type-check",
          phase: "wrong-should-fail",
          detail: "True should not equal 1",
        });
      }

      // b) preserveInput + returnsNewReference enforcement
      const mutatedInput = await runPyInBridge("neg-mutate-input", {
        kind: "code-writing",
        code: "def dobrar(valores):\n    valores.append(99)\n    valores.pop()\n    return valores",
        functionName: "dobrar",
        tests: [
          {
            label: "Não reutilizar referência",
            args: [[1, 2]],
            expected: [1, 2],
            preserveInput: true,
            returnsNewReference: true,
          },
        ],
      });
      if (mutatedInput.passed) {
        foundFailures.push({
          exerciseId: "returns-new-ref",
          phase: "wrong-should-fail",
          detail: "Returning same list reference should fail returnsNewReference",
        });
      }

      // c) expectedError enforcement when exception is NOT raised
      const missingError = await runPyInBridge("neg-missing-error", {
        kind: "code-writing",
        code: "def ler_quantidade(texto):\n    return -1",
        functionName: "ler_quantidade",
        tests: [{ label: "Negativo exige ValueError", args: ["-2"], expectedError: "ValueError" }],
      });
      if (missingError.passed) {
        foundFailures.push({
          exerciseId: "expected-error-check",
          phase: "wrong-should-fail",
          detail: "Returning normally should fail expectedError: ValueError",
        });
      }

      return foundFailures;
    }, bank.cases);

    expect(failures).toEqual([]);
  });

  test("blocks Python requests to app API and unapproved hosts via Worker CSP, and recovers after stopping an infinite loop", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let apiNetworkHits = 0;
    let externalNetworkHits = 0;

    await page.route("**/api/**", (route) => {
      if (route.request().url().includes("/api/v1/health")) {
        apiNetworkHits += 1;
      }
      return route.abort();
    });
    await page.route("https://unapproved.invalid/**", (route) => {
      externalNetworkHits += 1;
      return route.abort();
    });

    await page.goto("/cursos/python/licoes/py-fundamentos-01");
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();

    // 1. Attempt outbound requests to app API and unapproved host from Python (open_url + js.XMLHttpRequest)
    const networkProbeCode = `import pyodide.http

def total_cartoes(anteriores, novos):
    blocked = []
    for url in ("http://127.0.0.1:8789/api/v1/health", "https://unapproved.invalid/secret"):
        try:
            pyodide.http.open_url(url)
            blocked.append(False)
        except Exception:
            blocked.append(True)
    print("blocked:", blocked)
    return anteriores + novos`;

    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(networkProbeCode);
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("blocked: [True, True]", {
      timeout: 30_000,
    });
    expect(apiNetworkHits).toBe(0);
    expect(externalNetworkHits).toBe(0);

    // 2. Run infinite loop, interrupt via "Parar execução", then retry with valid solution
    const infiniteLoopCode = `def total_cartoes(anteriores, novos):
    while True:
        pass`;
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(infiniteLoopCode);
    await page.getByRole("button", { name: "Executar testes" }).click();

    const stopBtn = page.getByRole("button", { name: "Parar execução" });
    await expect(stopBtn).toBeVisible();
    await stopBtn.click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("Execução interrompida");

    // 3. Retry after termination with valid solution (py-fundamentos-01-writing)
    const lessonRaw = readJsonRecord(
      resolve(
        process.cwd(),
        "apps/web/public/content/courses/python/lessons/py-fundamentos-01.v1.json",
      ),
    );
    const writingEx = isBuiltLesson(lessonRaw)
      ? lessonRaw.exercises.find((ex) => ex.type === "code-writing")
      : undefined;
    const validSolution = writingEx?.workedSolution?.code ?? "";
    expect(validSolution.length).toBeGreaterThan(0);

    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(validSolution);
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("Todos os testes passaram!", {
      timeout: 30_000,
    });
  });

  test("measures representative mobile Pyodide startup on capstone py-aplicado-06 and verifies axe", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });

    // Apply mid-range mobile CPU (4x) and Fast 4G network throttling (10 Mbps / 40ms RTT)
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 40,
      downloadThroughput: (10 * 1024 * 1024) / 8,
      uploadThroughput: (5 * 1024 * 1024) / 8,
    });

    let pyodideBytes = 0;
    page.on("response", (response) => {
      if (response.url().includes("/pyodide/")) {
        const len = Number(response.headers()["content-length"] ?? "0");
        if (Number.isFinite(len) && len > 0) {
          pyodideBytes += len;
        }
      }
    });

    await page.goto("/cursos/python/licoes/py-aplicado-06");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();

    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(CAPSTONE_PYTHON_SOLUTION);

    const startedAt = Date.now();
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("Todos os testes passaram!", {
      timeout: 60_000,
    });
    const mobileColdStartMs = Date.now() - startedAt;

    // Remove throttling before running axe so DOM inspection is fast
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    console.log(
      `[Pyodide mobile profile 4x CPU / 10Mbps 4G] cold startup + 6 CSV capstone tests: ${String(mobileColdStartMs)} ms (transferred headers ~${String(Math.round(pyodideBytes / 1024))} KiB)`,
    );
    expect(mobileColdStartMs).toBeLessThan(35_000);

    const axeResult = await new AxeBuilder({ page }).analyze();
    expect(axeResult.violations).toEqual([]);
  });

  test("Python syllabus page lists all 5 modules, passes axe, and reflows cleanly on narrow mobile", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/cursos/python");
    await expect(
      page.getByRole("heading", { level: 1, name: "Python do zero à prática" }),
    ).toBeVisible();
    for (const moduleId of [
      "py-fundamentos",
      "py-controle",
      "py-funcoes",
      "py-colecoes",
      "py-aplicado",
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
