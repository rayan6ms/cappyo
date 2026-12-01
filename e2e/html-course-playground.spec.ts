import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const CAPSTONE_HTML_SOLUTION = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Feira de oficinas</title>
</head>
<body>
  <header>
    <h1>Feira de oficinas</h1>
    <nav><a href="#inscricao">Ir para inscrição</a></nav>
  </header>
  <main>
    <section>
      <h2>Sobre a feira</h2>
      <p>A feira será em <time datetime="2027-10-16">16 de outubro de 2027</time>.</p>
      <details>
        <summary>O que levar?</summary>
        <p>Leve um caderno.</p>
      </details>
    </section>
    <section id="inscricao">
      <h2>Inscrição</h2>
      <form method="post">
        <label for="email">E-mail</label>
        <input type="email" id="email" name="email" autocomplete="email" required>
        <button type="submit">Quero participar</button>
      </form>
    </section>
  </main>
  <footer><p>Organização: Centro Cultural.</p></footer>
</body>
</html>`;

test.describe("HTML course isolated playground, fixtures, CSP isolation, and keyboard behavior", () => {
  test("verifies isolated origin CSP headers, fixture loading, and blocking of API and unapproved host requests", async ({
    page,
  }) => {
    const requestedUrls: string[] = [];
    let apiNetworkHits = 0;
    let externalNetworkHits = 0;
    let sandboxCsp = "";
    page.on("request", (request) => {
      requestedUrls.push(request.url());
    });
    page.on("response", (response) => {
      if (response.url().includes("127.0.0.1:8791/sandbox.html")) {
        sandboxCsp = response.headers()["content-security-policy"] ?? "";
      }
    });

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

    // 1. Home does not load playground iframe
    await page.goto("/");
    await expect(page.getByTestId("course-card-html")).toContainText("5 módulos · 29 lições");
    expect(requestedUrls.some((url) => url.includes("127.0.0.1:8791"))).toBe(false);

    // 2. Open HTML image fixture lesson (html-navegacao-04)
    await page.goto("/cursos/html/licoes/html-navegacao-04");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();

    const iframe = page.getByTestId("html-preview-iframe");
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("src", "http://127.0.0.1:8791/sandbox.html");
    await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");

    await expect.poll(() => sandboxCsp).toContain("connect-src 'none'");
    expect(sandboxCsp).toContain("form-action 'none'");
    expect(sandboxCsp).toContain("script-src 'self'");
    expect(sandboxCsp).toContain("img-src 'self' data:");

    // 3. Inject malicious script + API image probe + unapproved host probe and verify blocked by CSP
    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();
    const maliciousProbe = `<h2>Como chegar</h2>
<script>fetch("http://127.0.0.1:8789/api/v1/health"); window.pwned = true;</script>
<img src="http://127.0.0.1:8789/api/v1/health" alt="api probe">
<img src="https://unapproved.invalid/pixel.png" alt="external probe">
<img src="./fixtures/mapa-480.png" alt="Entrada pela Rua das Flores, com a rampa à direita" width="480" height="300">
<img src="./fixtures/ondas.png" alt="" width="120" height="24">`;

    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(maliciousProbe);
    await page.getByRole("button", { name: "Executar testes" }).click();

    const frame = page.frameLocator('[data-testid="html-preview-iframe"]');
    const mapImage = frame.locator('img[src="/courses/html/fixtures/mapa-480.png"]');
    await expect(mapImage).toBeVisible();
    await expect
      .poll(() => mapImage.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    // Verify CSP blocks both API and unapproved host fetches/images from inside the isolated iframe
    const apiImg = frame.locator('img[alt="api probe"]');
    const extImg = frame.locator('img[alt="external probe"]');
    await expect.poll(() => apiImg.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);
    await expect.poll(() => extImg.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);

    const isolationChecks = await frame.locator("body").evaluate(async () => {
      const apiFetchBlocked = await fetch("http://127.0.0.1:8789/api/v1/health")
        .then(() => false)
        .catch(() => true);
      const externalFetchBlocked = await fetch("https://unapproved.invalid/data")
        .then(() => false)
        .catch(() => true);
      let parentAccessBlocked = false;
      try {
        parentAccessBlocked = window.parent.document.title.length < 0;
      } catch {
        parentAccessBlocked = true;
      }
      return {
        apiFetchBlocked,
        externalFetchBlocked,
        parentAccessBlocked,
        scriptRan: "pwned" in window,
        iframeOrigin: window.location.origin,
      };
    });

    expect(isolationChecks).toEqual({
      apiFetchBlocked: true,
      externalFetchBlocked: true,
      parentAccessBlocked: true,
      scriptRan: false,
      iframeOrigin: "http://127.0.0.1:8791",
    });
    expect(apiNetworkHits).toBe(0);
    expect(externalNetworkHits).toBe(0);

    // 4. Replace with clean valid solution and verify passing DOM checks
    const cleanSolution = `<h2>Como chegar</h2>
<img src="./fixtures/mapa-480.png" alt="Entrada pela Rua das Flores, com a rampa à direita" width="480" height="300">
<img src="./fixtures/ondas.png" alt="" width="120" height="24">`;
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(cleanSolution);
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Estrutura HTML validada com sucesso!",
    );
  });

  test("verifies document-mode capstone, keyboard details toggle, #id anchor, local form submission simulation, and axe", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.goto("/cursos/html/licoes/html-aplicado-06");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByRole("button", { name: /4\. Desafio de escrita/i }).click();
    const editor = page.getByTestId("code-editor").locator(".cm-content");
    await expect(editor).toBeVisible();

    // Wrong incomplete HTML fails cleanly
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText("<h1>Feira</h1>");
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText("verificações passaram");

    // Complete valid capstone document passes all DOM checks
    await editor.click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(CAPSTONE_HTML_SOLUTION);
    await page.getByRole("button", { name: "Executar testes" }).click();
    await expect(page.getByTestId("exercise-feedback")).toContainText(
      "Estrutura HTML validada com sucesso!",
    );

    const frame = page.frameLocator('[data-testid="html-preview-iframe"]');

    // Anchor #inscricao works inside preview without leaving lesson URL
    await frame.getByRole("link", { name: "Ir para inscrição" }).click();
    await expect(page).toHaveURL(/\/cursos\/html\/licoes\/html-aplicado-06$/);

    // Keyboard Enter toggles native <details><summary>
    const summary = frame.locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(frame.locator("details")).toHaveAttribute("open", "");
    await expect(frame.getByText("Leve um caderno.")).toBeVisible();

    // Clicking <label> focuses <input>, and valid form submit is simulated locally
    await frame.getByText("E-mail").click();
    await expect(frame.locator("input#email")).toBeFocused();
    await frame.locator("input#email").fill("pessoa@example.com");
    await frame.getByRole("button", { name: "Quero participar" }).click();
    await expect(frame.locator("#preview-status")).toContainText("Envio simulado localmente");

    // Accessibility check on the HTML lesson UI (excluding learner-authored document inside the preview iframe)
    const axeResult = await new AxeBuilder({ page })
      .exclude('[data-testid="html-preview-iframe"]')
      .analyze();
    expect(axeResult.violations).toEqual([]);
  });

  test("HTML syllabus page lists all 5 modules, passes axe, and reflows cleanly on narrow mobile", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/cursos/html");
    await expect(
      page.getByRole("heading", { level: 1, name: "HTML do zero à prática" }),
    ).toBeVisible();
    for (const moduleId of [
      "html-fundamentos",
      "html-navegacao",
      "html-semantica",
      "html-formularios",
      "html-aplicado",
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
