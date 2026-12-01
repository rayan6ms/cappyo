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

test.describe("First guest JavaScript lesson (production assets via Wrangler)", () => {
  test("loads CodeMirror and QuickJS Worker/WASM strictly on demand", async ({ page }) => {
    const codeEditorAsset = findProductionAsset(/^CodeEditor-.*\.js$/);
    const workerAsset = findProductionAsset(/^quickjs\.worker-.*\.js$/);
    const wasmAsset = findProductionAsset(/^emscripten-module-.*\.wasm$/);

    const requestedUrls: string[] = [];
    page.on("request", (request) => {
      requestedUrls.push(request.url());
    });

    await page.route("**/api/**", (route) => route.abort());

    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: /Aprenda programação/i }),
    ).toBeVisible();
    const jsLessonLink = page.locator('a[href="/cursos/javascript/licoes/js-fundamentos-01"]');
    await expect(jsLessonLink).toBeVisible();

    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(workerAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(wasmAsset))).toBe(false);

    await jsLessonLink.click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Variáveis e constantes" }),
    ).toBeVisible();

    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(workerAsset))).toBe(false);
    expect(requestedUrls.some((url) => url.includes(wasmAsset))).toBe(false);

    await page.getByRole("button", { name: /3\. Lacuna de código/i }).click();
    await page.getByLabel(/Trecho que substitui/i).fill("+");
    await page.getByRole("button", { name: "Executar" }).click();

    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Código executado com sucesso!",
    );
    expect(requestedUrls.some((url) => url.includes(workerAsset))).toBe(true);
    expect(requestedUrls.some((url) => url.includes(wasmAsset))).toBe(true);
    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(false);

    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    await expect(page.getByTestId("code-editor")).toBeVisible();
    expect(requestedUrls.some((url) => url.includes(codeEditorAsset))).toBe(true);
  });

  test("completes all 4 exercises with API unavailable, handles wrong answers, stop/timeout retry, keyboard hint disclosure, and refresh recovery", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());

    await page.goto("/cursos/javascript/licoes/js-fundamentos-01");
    await expect(
      page.getByRole("heading", { level: 1, name: "Variáveis e constantes" }),
    ).toBeVisible();

    // 1. Multiple choice: empty submit stays disabled, wrong answer first, then correct answer
    const verifyButton = page.getByRole("button", { name: "Verificar" });
    await expect(verifyButton).toBeDisabled();

    await page.getByRole("radio", { name: "const" }).click();
    await expect(verifyButton).toBeEnabled();
    await verifyButton.click();
    const feedback = page.getByTestId("exercise-feedback");
    await expect(feedback).toContainText("Ainda não é essa opção");
    await expect(feedback).toBeFocused();

    await page.getByRole("radio", { name: "let" }).click();
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(feedback).toContainText("Resposta correta!");
    await page.getByRole("button", { name: "Continuar" }).click();

    // 2. Text completion: wrong case first, then correct keyword via Enter key
    const textInput = page.getByLabel("Palavra para completar a lacuna");
    await expect(textInput).toHaveAttribute("aria-invalid", "false");
    await textInput.fill("CONST");
    await textInput.press("Enter");
    await expect(feedback).toContainText("Revise a palavra-chave");
    await expect(textInput).toHaveAttribute("aria-invalid", "true");

    await textInput.fill("const");
    await textInput.press("Enter");
    await expect(feedback).toContainText("Lacuna correta!");
    await page.getByRole("button", { name: "Continuar" }).click();

    // 3. Code completion: wrong operator first, then correct operator in QuickJS Worker
    const codeInput = page.getByLabel(/Trecho que substitui/i);
    await codeInput.fill("-");
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("Resultado diferente do esperado");

    await codeInput.fill("+");
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("Código executado com sucesso!");
    await page.getByRole("button", { name: "Continuar" }).click();

    // 4. Code writing: test dock hint button with keyboard
    const hintTrigger = page.getByRole("button", { name: "Dica" });
    await expect(hintTrigger).toHaveAttribute("aria-expanded", "false");
    await hintTrigger.focus();
    await page.keyboard.press("Enter");
    await expect(hintTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.getByText(/Comece pelo total e retire a quantidade reservada/i),
    ).toBeVisible();

    const editorContent = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editorContent).toBeVisible();

    // Test infinite loop interruption / stop + retry recovery
    await editorContent.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("function lugaresLivres(total, reservas) { while (true) {} }");
    await page.getByRole("button", { name: "Executar" }).click();

    const stopButton = page.getByRole("button", { name: "Parar" });
    if (await stopButton.isVisible().catch(() => false)) {
      await stopButton.click();
    }
    await expect(feedback).toContainText(/Execução interrompida|Tempo limite excedido/);

    // Save a wrong draft first, reload to verify IndexedDB draft & progress recovery
    await editorContent.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("function lugaresLivres(total, reservas) { return total + reservas }");
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("1 de 3 testes passaram");

    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "Variáveis e constantes" }),
    ).toBeVisible();
    await expect(page.getByText("3 de 4 atividades concluídas")).toBeVisible();
    await expect(page.getByTestId("code-editor").locator(".cm-content")).toContainText(
      "return total + reservas",
    );

    // Fix code and complete lesson
    const reloadedEditor = page.getByTestId("code-editor").locator(".cm-content");
    await reloadedEditor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("function lugaresLivres(total, reservas) { return total - reservas }");
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("Todos os testes passaram!");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("lesson-complete-banner")).toBeVisible();

    // Return to course syllabus and catalog to verify persisted completion
    await page.getByRole("link", { name: "Ver trilha" }).click();
    await expect(
      page.getByRole("button", { name: /Concluída \(4\/4\) — Variáveis e constantes/i }),
    ).toBeVisible();

    await page
      .getByRole("navigation", { name: "Trilha de navegação" })
      .getByRole("link", { name: "Cursos" })
      .click();
    await expect(page.getByTestId("course-card-javascript")).toContainText(
      "1 de 29 lições concluídas",
    );
    await expect(
      page.locator('a[href="/cursos/javascript/licoes/js-fundamentos-02"]'),
    ).toBeVisible();
  });

  test("passes axe accessibility checks and reflows cleanly on narrow mobile viewports", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(
      page.locator('a[href="/cursos/javascript/licoes/js-fundamentos-01"]'),
    ).toBeVisible();

    const homeAxe = await new AxeBuilder({ page }).analyze();
    expect(homeAxe.violations).toEqual([]);

    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(homeOverflow).toBe(false);

    await page.goto("/cursos/javascript/licoes/js-fundamentos-01");
    await expect(
      page.getByRole("heading", { level: 1, name: "Variáveis e constantes" }),
    ).toBeVisible();

    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    await expect(page.getByTestId("code-editor")).toBeVisible();
    await page.getByRole("button", { name: "Dica" }).click();

    const lessonAxe = await new AxeBuilder({ page }).analyze();
    expect(lessonAxe.violations).toEqual([]);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });
});
