import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("SQL multi-module syllabus, transaction verification, DDL schema checks, and JOIN tie-breaking", () => {
  test("verifies all 5 SQL modules, dml-04 explicit transaction requirement, ddl-04 inline FK, and join-04 flexible alias + tie-break in browser sql.js Worker", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());

    // 1. Open SQL syllabus from Home
    await page.goto("/");
    await expect(page.getByTestId("course-card-sql")).toContainText("5 módulos · 29 lições");
    await page.locator('a[href="/cursos/sql"]').click();

    await expect(page.getByRole("heading", { level: 1, name: "SQL na prática" })).toBeVisible();
    for (const moduleId of ["sql-basico", "manipulacao", "where-avancado", "tabelas", "join"]) {
      await expect(page.getByTestId(`module-section-${moduleId}`)).toBeVisible();
    }

    // 2. dml-04-writing: requires explicit BEGIN TRANSACTION + COMMIT in addition to final stock
    await page.locator('button[data-lesson-id="dml-04"]').click();
    await page.getByTestId("path-node-cta").click();
    await expect(page.getByTestId("prerequisite-notice")).toBeVisible();
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const dmlEditor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(dmlEditor).toBeVisible();

    const feedback = page.getByTestId("exercise-feedback");

    // Bare UPDATE without transaction must be rejected
    await dmlEditor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("UPDATE products SET stock = 0 WHERE id = 2;");
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("transação explícita");

    // Explicit BEGIN TRANSACTION + COMMIT must pass
    await dmlEditor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(
      "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 2; COMMIT;",
    );
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("Consulta validada com sucesso!");

    // 3. ddl-04-writing: accepts valid inline REFERENCES schema style
    await page.goto("/cursos/sql/licoes/ddl-04");
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const ddlEditor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(ddlEditor).toBeVisible();
    await ddlEditor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(
      "CREATE TABLE reviews (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), product_id INTEGER REFERENCES products(id));",
    );
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("Consulta validada com sucesso!");

    // 4. join-04-writing: accepts alternate alias and tie-breaking order
    await page.goto("/cursos/sql/licoes/join-04");
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const joinEditor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(joinEditor).toBeVisible();
    await joinEditor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(
      "SELECT u.name, COUNT(o.id) AS total_pedidos FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id, u.name ORDER BY total_pedidos DESC, u.name DESC;",
    );
    await page.getByRole("button", { name: "Executar" }).click();
    await expect(feedback).toContainText("Consulta validada com sucesso!");
    await expect(page.getByTestId("sql-result-table")).toContainText("João Silva");
  });

  test("SQL syllabus page passes axe accessibility checks and narrow mobile reflow", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/cursos/sql");
    await expect(page.getByRole("heading", { level: 1, name: "SQL na prática" })).toBeVisible();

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
