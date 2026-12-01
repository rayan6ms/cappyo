import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("JavaScript multi-module navigation, prerequisites, cross-module resume, and async execution", () => {
  test("navigates full 5-module syllabus, displays non-blocking prerequisites, resumes across modules, and runs async exercises in QuickJS Worker", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());

    // 1. Open course syllabus from Home
    await page.goto("/");
    await expect(page.getByTestId("course-card-javascript")).toContainText("5 módulos · 29 lições");
    await page.locator('a[href="/cursos/javascript"]').click();

    await expect(
      page.getByRole("heading", { level: 1, name: "JavaScript do zero à prática" }),
    ).toBeVisible();
    await expect(page.getByTestId("course-progress-summary")).toContainText(
      "0 de 29 lições concluídas",
    );

    // All 5 modules are listed
    for (const moduleId of [
      "js-fundamentos",
      "js-controle",
      "js-funcoes",
      "js-colecoes",
      "js-aplicado",
    ]) {
      await expect(page.getByTestId(`module-section-${moduleId}`)).toBeVisible();
    }

    // 2. Open Module 1 challenge lesson via shared path popover and return to syllabus via topbar close button
    await page.locator('button[data-lesson-id="js-fundamentos-05"]').click();
    await expect(page.getByTestId("path-node-popover")).toContainText("Desafio do módulo");
    await page.getByTestId("path-node-cta").click();
    await expect(page.getByText("Desafio do módulo")).toBeVisible();
    await page.getByRole("link", { name: "Sair da lição" }).click();
    await expect(page).toHaveURL(/\/cursos\/javascript$/);

    // 3. Open Module 2 Lesson 1 directly via shared path popover and verify non-blocking prerequisite notice pointing back to js-fundamentos-05
    await page.locator('button[data-lesson-id="js-controle-01"]').click();
    await page.getByTestId("path-node-cta").click();
    await expect(page).toHaveURL(/\/cursos\/javascript\/licoes\/js-controle-01$/);
    const prereqNotice = page.getByTestId("prerequisite-notice");
    await expect(prereqNotice).toBeVisible();
    await expect(
      prereqNotice.locator('a[href="/cursos/javascript/licoes/js-fundamentos-05"]'),
    ).toBeVisible();

    // Complete first activity in Module 2 Lesson 1 to verify cross-module resume
    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Verificar" }).click();
    const feedback = page.getByTestId("exercise-feedback");
    await expect(feedback).toBeVisible();
    // If first radio wasn't correct, pick each until correct so we stay resilient to option order
    const radioCount = await page.getByRole("radio").count();
    for (let i = 1; i < radioCount; i += 1) {
      const text = (await feedback.textContent()) ?? "";
      if (text.includes("Resposta correta!")) {
        break;
      }
      await page.getByRole("radio").nth(i).click();
      await page.getByRole("button", { name: "Verificar" }).click();
    }
    await expect(feedback).toContainText("Resposta correta!");

    // Return to /cursos/javascript and / and verify resume points to Module 2 (js-controle-01)
    await page.getByRole("link", { name: "Sair da lição" }).click();
    await expect(page.getByTestId("course-resume-link")).toHaveAttribute(
      "href",
      "/cursos/javascript/licoes/js-controle-01",
    );

    await page
      .getByRole("navigation", { name: "Trilha de navegação" })
      .getByRole("link", { name: "Cursos" })
      .click();
    await expect(page.locator('a[href="/cursos/javascript/licoes/js-controle-01"]')).toBeVisible();

    // 4. Verify async: true code-completion and code-writing in real QuickJS Web Worker (Module 5)
    await page.goto("/cursos/javascript/licoes/js-aplicado-05");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByRole("button", { name: /3\. Lacuna de código/i }).click();
    await page.getByLabel(/Trecho que substitui/i).fill("await");
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Código executado com sucesso!",
    );

    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(
      "async function somarPontosAsync(manha, tarde) { const a = await Promise.resolve(manha); const b = await Promise.resolve(tarde); return a + b }",
    );
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("Todos os testes passaram!");
  });

  test("course syllabus page passes axe accessibility checks and narrow mobile reflow", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/cursos/javascript");
    await expect(
      page.getByRole("heading", { level: 1, name: "JavaScript do zero à prática" }),
    ).toBeVisible();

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
