import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const distAssetsDir = resolve(process.cwd(), "apps/web/dist/assets");

function findProductionAsset(pattern: RegExp): string {
  const files = readdirSync(distAssetsDir);
  const match = files.find((name) => pattern.test(name));
  if (!match) {
    throw new Error(
      `Missing expected production asset matching ${String(pattern)} in ${distAssetsDir}`,
    );
  }
  return match;
}

test.describe("First guest SQL lesson (production assets via Wrangler)", () => {
  test("loads sql.js Worker, SQLite WASM, and CodeMirror SQL strictly on demand", async ({
    page,
  }) => {
    const codeEditorAsset = findProductionAsset(/^CodeEditor-.*\.js$/);
    const sqlWorkerAsset = findProductionAsset(/^sqljs\.worker-.*\.js$/);
    const sqlWasmAsset = findProductionAsset(/^sql-wasm-browser-.*\.wasm$/);
    const quickjsWorkerAsset = findProductionAsset(/^quickjs\.worker-.*\.js$/);

    const requestedUrls: string[] = [];
    page.on("request", (request) => {
      requestedUrls.push(request.url());
    });

    await page.route("**/api/**", (route) => route.abort());

    await page.goto("/");
    const sqlLessonLink = page.locator('a[href="/cursos/sql/licoes/sql-intro-01"]');
    await expect(sqlLessonLink).toBeVisible();

    expect(requestedUrls.some((url) => url.includes(sqlWorkerAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(sqlWasmAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(false);

    await sqlLessonLink.click();
    await expect(page.getByRole("heading", { level: 1, name: "Comandos básicos" })).toBeVisible();

    expect(requestedUrls.some((url) => url.includes(sqlWorkerAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(sqlWasmAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(false);

    await page.getByRole("button", { name: /3\. Lacuna de código/i }).click();
    await page.getByLabel(/Trecho que substitui/i).fill("NAME");
    await page.getByRole("button", { name: "Executar e verificar" }).click();

    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Código executado com sucesso!",
    );
    expect(requestedUrls.some((url) => url.includes(sqlWorkerAsset))).toBe(true);
    expect(requestedUrls.some((url) => url.includes(sqlWasmAsset))).toBe(true);
    expect(requestedUrls.some((url) => url.includes(quickjsWorkerAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(false);

    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    await expect(page.getByTestId("code-editor")).toBeVisible();
    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(true);
  });

  test("completes SQL lesson with fresh disposable fixture per run, alternative valid queries, wrong answers, axe, and narrow mobile layout", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/cursos/sql/licoes/sql-intro-01");
    await expect(page.getByRole("heading", { level: 1, name: "Comandos básicos" })).toBeVisible();

    const feedback = page.getByTestId("exercise-feedback");

    // 1. Multiple choice
    await page.getByRole("radio", { name: "INSERT" }).check();
    await page.getByRole("button", { name: "Verificar resposta" }).click();
    await expect(feedback).toContainText("Ainda não é essa opção");

    await page.getByRole("radio", { name: "SELECT" }).check();
    await page.getByRole("button", { name: "Verificar resposta" }).click();
    await expect(feedback).toContainText("Resposta correta!");
    await page.getByRole("button", { name: "Próximo exercício" }).click();

    // 2. Text completion (case-insensitive SQL)
    const textInput = page.getByLabel("Palavra para completar a lacuna");
    await textInput.fill("from");
    await textInput.press("Enter");
    await expect(feedback).toContainText("Lacuna correta!");
    await page.getByRole("button", { name: "Próximo exercício" }).click();

    // 3. Code completion: wrong column first, then valid quoted alternative
    const codeInput = page.getByLabel(/Trecho que substitui/i);
    await codeInput.fill("email");
    await page.getByRole("button", { name: "Executar e verificar" }).click();
    await expect(feedback).toContainText("Resultado diferente do esperado");
    await expect(page.getByTestId("sql-result-table")).toBeVisible();

    await codeInput.fill('"name"');
    await page.getByRole("button", { name: "Executar e verificar" }).click();
    await expect(feedback).toContainText("Código executado com sucesso!");
    await page.getByRole("button", { name: "Próximo exercício" }).click();

    // 4. Code writing: destructive query must NOT poison the next run (fresh fixture per run!)
    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();

    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(
      "DELETE FROM orders; DELETE FROM users; SELECT name, email FROM users;",
    );
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(feedback).toContainText("Resultado diferente do esperado");

    // Wrong query missing WHERE
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("SELECT name, email FROM users;");
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(feedback).toContainText("Esperava 3 linha(s), mas obteve 5");
    await expect(page.getByTestId("sql-result-table")).toBeVisible();

    // Valid alternative using active = 1 and ORDER BY name (verifies fresh fixture restored all users!)
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("SELECT name, email FROM users WHERE active = 1 ORDER BY name;");
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(feedback).toContainText("Consulta validada com sucesso!");
    await expect(page.getByTestId("sql-result-table")).toContainText("João Silva");
    await expect(page.getByTestId("lesson-complete-banner")).toBeVisible();

    const axeResult = await new AxeBuilder({ page }).analyze();
    expect(axeResult.violations).toEqual([]);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }

    await page.reload();
    await expect(page.getByText("4 de 4 atividades concluídas")).toBeVisible();
  });
});
