import {
  applyScenarioInteractions,
  CSS_COURSE_BASE_STYLES,
  evaluateCssScenarioInDocument,
  specializeCssForScenario,
} from "@cappyo/content-build/css";
import {
  evaluateDomChecks,
  sanitizePreviewMarkup,
  type DomCaseResult,
} from "@cappyo/content-build/dom";
import type { CssFixtureSpec, CssScenarioSpec, DomCheckSpec } from "@cappyo/content-build/types";

interface HtmlPreviewMessage {
  type: "cappyo:html-preview";
  courseId: string;
  parseMode: "fragment" | "document";
  html: string;
}

interface HtmlRunMessage {
  type: "cappyo:html-run";
  requestId: string;
  courseId: string;
  parseMode: "fragment" | "document";
  html: string;
  checks: DomCheckSpec[];
}

interface CssPreviewMessage {
  type: "cappyo:css-preview";
  courseId: string;
  fixture: CssFixtureSpec;
  css: string;
  colorScheme: "light" | "dark";
  reducedMotion: "no-preference" | "reduce";
  previewWidth?: number;
}

interface CssRunMessage {
  type: "cappyo:css-run";
  requestId: string;
  courseId: string;
  fixture: CssFixtureSpec;
  css: string;
  scenarios: CssScenarioSpec[];
  colorScheme: "light" | "dark";
  reducedMotion: "no-preference" | "reduce";
  previewWidth?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isParseMode(value: unknown): value is "fragment" | "document" {
  return value === "fragment" || value === "document";
}

function isCssFixture(value: unknown): value is CssFixtureSpec {
  return (
    isRecord(value) &&
    typeof value["html"] === "string" &&
    (value["css"] === undefined || typeof value["css"] === "string")
  );
}

function isColorScheme(value: unknown): value is "light" | "dark" {
  return value === "light" || value === "dark";
}

function isReducedMotion(value: unknown): value is "no-preference" | "reduce" {
  return value === "no-preference" || value === "reduce";
}

function isHtmlPreviewMessage(value: unknown): value is HtmlPreviewMessage {
  return (
    isRecord(value) &&
    value["type"] === "cappyo:html-preview" &&
    typeof value["courseId"] === "string" &&
    isParseMode(value["parseMode"]) &&
    typeof value["html"] === "string"
  );
}

function isHtmlRunMessage(value: unknown): value is HtmlRunMessage {
  return (
    isRecord(value) &&
    value["type"] === "cappyo:html-run" &&
    typeof value["requestId"] === "string" &&
    typeof value["courseId"] === "string" &&
    isParseMode(value["parseMode"]) &&
    typeof value["html"] === "string" &&
    Array.isArray(value["checks"])
  );
}

function isCssPreviewMessage(value: unknown): value is CssPreviewMessage {
  return (
    isRecord(value) &&
    value["type"] === "cappyo:css-preview" &&
    typeof value["courseId"] === "string" &&
    isCssFixture(value["fixture"]) &&
    typeof value["css"] === "string" &&
    isColorScheme(value["colorScheme"]) &&
    isReducedMotion(value["reducedMotion"])
  );
}

function isCssRunMessage(value: unknown): value is CssRunMessage {
  return (
    isRecord(value) &&
    value["type"] === "cappyo:css-run" &&
    typeof value["requestId"] === "string" &&
    typeof value["courseId"] === "string" &&
    isCssFixture(value["fixture"]) &&
    typeof value["css"] === "string" &&
    Array.isArray(value["scenarios"]) &&
    isColorScheme(value["colorScheme"]) &&
    isReducedMotion(value["reducedMotion"])
  );
}

const previewRoot = document.getElementById("preview-root");
const statusBanner = document.getElementById("preview-status");

function setStatusNotice(message: string | null): void {
  if (!statusBanner) {
    return;
  }
  if (!message) {
    statusBanner.textContent = "";
    statusBanner.hidden = true;
    return;
  }
  statusBanner.textContent = message;
  statusBanner.hidden = false;
}

function safeCourseFixtureBase(courseId: string): string {
  const cleanId = courseId.replace(/[^a-z0-9_-]/gi, "");
  return `/courses/${cleanId}/fixtures/`;
}

function renderHtmlPreview(
  courseId: string,
  parseMode: "fragment" | "document",
  html: string,
): void {
  if (!previewRoot) {
    return;
  }
  setStatusNotice(null);
  if (!html.trim()) {
    previewRoot.innerHTML =
      '<p class="preview-placeholder">A prévia do seu HTML aparecerá aqui.</p>';
    return;
  }
  const fixtureBase = safeCourseFixtureBase(courseId);
  previewRoot.innerHTML = sanitizePreviewMarkup(html, parseMode, fixtureBase, document);
}

function mountIsolatedCssIframe(
  widthPx: number | undefined,
  heightPx: number,
  hidden: boolean,
): Promise<HTMLIFrameElement> {
  return new Promise<HTMLIFrameElement>((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.src = "/css-eval.html";
    iframe.title = hidden ? "Avaliação isolada de CSS" : "Prévia renderizada do CSS";
    if (hidden) {
      iframe.setAttribute("aria-hidden", "true");
      iframe.tabIndex = -1;
      iframe.style.position = "fixed";
      iframe.style.left = "-99999px";
      iframe.style.top = "0";
      iframe.style.width = `${String(widthPx ?? 800)}px`;
      iframe.style.height = `${String(heightPx)}px`;
      iframe.style.border = "0";
      iframe.style.visibility = "hidden";
    } else {
      iframe.style.display = "block";
      iframe.style.width = widthPx !== undefined ? `${String(widthPx)}px` : "100%";
      iframe.style.maxWidth = "100%";
      iframe.style.height = `${String(heightPx)}px`;
      iframe.style.border = "1px solid #cbd5e1";
      iframe.style.borderRadius = "0.5rem";
      iframe.style.background = "#ffffff";
    }

    const timer = setTimeout(() => {
      iframe.remove();
      reject(new Error("Tempo limite excedido ao preparar o ambiente de avaliação CSS."));
    }, 4000);

    iframe.addEventListener(
      "load",
      () => {
        clearTimeout(timer);
        resolve(iframe);
      },
      { once: true },
    );

    if (hidden) {
      document.body.appendChild(iframe);
    } else if (previewRoot) {
      previewRoot.innerHTML = "";
      previewRoot.appendChild(iframe);
    }
  });
}

function populateCssDocument(
  doc: Document,
  courseId: string,
  fixture: CssFixtureSpec,
  cssText: string,
  options: {
    colorScheme: "light" | "dark";
    reducedMotion: "no-preference" | "reduce";
    emulateInteractions: boolean;
  },
): void {
  const head = doc.head;
  for (const existing of Array.from(head.querySelectorAll("style[data-cappyo-style]"))) {
    existing.remove();
  }

  const baseStyle = doc.createElement("style");
  baseStyle.dataset["cappyoStyle"] = "base";
  baseStyle.textContent = CSS_COURSE_BASE_STYLES;
  head.appendChild(baseStyle);

  if (fixture.css && fixture.css.trim().length > 0) {
    const fixtureStyle = doc.createElement("style");
    fixtureStyle.dataset["cappyoStyle"] = "fixture";
    fixtureStyle.textContent = specializeCssForScenario(fixture.css, options);
    head.appendChild(fixtureStyle);
  }

  const userStyle = doc.createElement("style");
  userStyle.dataset["cappyoStyle"] = "user";
  userStyle.textContent = specializeCssForScenario(cssText, options);
  head.appendChild(userStyle);

  const fixtureBase = safeCourseFixtureBase(courseId);
  doc.body.innerHTML = sanitizePreviewMarkup(fixture.html, "fragment", fixtureBase, doc);

  doc.body.addEventListener("submit", (event) => {
    event.preventDefault();
    setStatusNotice("Envio simulado localmente na prévia (nenhum dado foi enviado pela rede).");
  });
}

let liveCssRenderToken = 0;

async function renderCssPreview(msg: CssPreviewMessage): Promise<void> {
  if (!previewRoot) {
    return;
  }
  const token = (liveCssRenderToken += 1);
  setStatusNotice(null);

  const existing = previewRoot.querySelector<HTMLIFrameElement>('iframe[data-cappyo-live-css="1"]');
  let iframe: HTMLIFrameElement;
  if (existing && existing.contentDocument?.body) {
    iframe = existing;
    iframe.style.width = msg.previewWidth !== undefined ? `${String(msg.previewWidth)}px` : "100%";
  } else {
    iframe = await mountIsolatedCssIframe(msg.previewWidth, 240, false);
    if (token !== liveCssRenderToken) {
      return;
    }
    iframe.dataset["cappyoLiveCss"] = "1";
  }

  const doc = iframe.contentDocument;
  if (!doc) {
    return;
  }
  populateCssDocument(doc, msg.courseId, msg.fixture, msg.css, {
    colorScheme: msg.colorScheme,
    reducedMotion: msg.reducedMotion,
    emulateInteractions: false,
  });
}

async function runCssScenarios(msg: CssRunMessage): Promise<{
  passed: boolean;
  caseResults: DomCaseResult[];
}> {
  const allResults: DomCaseResult[] = [];
  const includeScenarioLabel = msg.scenarios.length > 1;

  for (const scenario of msg.scenarios) {
    const width = scenario.viewport?.width ?? 800;
    const height = scenario.viewport?.height ?? 600;
    const colorScheme = scenario.media?.colorScheme ?? "light";
    const reducedMotion = scenario.media?.reducedMotion ?? "no-preference";

    const evalIframe = await mountIsolatedCssIframe(width, height, true);
    try {
      const doc = evalIframe.contentDocument;
      const win = evalIframe.contentWindow;
      if (!doc || !win) {
        allResults.push({
          label: scenario.label,
          passed: false,
          error: "Documento de avaliação CSS indisponível.",
        });
        continue;
      }

      // 1. Insert HTML fixture first and apply interaction markers BEFORE inserting styles
      // so initial style resolution lands directly on the final hovered/focused state
      // without waiting for transition animations.
      const fixtureBase = safeCourseFixtureBase(msg.courseId);
      doc.body.innerHTML = sanitizePreviewMarkup(msg.fixture.html, "fragment", fixtureBase, doc);
      applyScenarioInteractions(doc, scenario.interactions);

      const baseStyle = doc.createElement("style");
      baseStyle.dataset["cappyoStyle"] = "base";
      baseStyle.textContent = CSS_COURSE_BASE_STYLES;
      doc.head.appendChild(baseStyle);

      if (msg.fixture.css && msg.fixture.css.trim().length > 0) {
        const fixtureStyle = doc.createElement("style");
        fixtureStyle.dataset["cappyoStyle"] = "fixture";
        fixtureStyle.textContent = specializeCssForScenario(msg.fixture.css, {
          colorScheme,
          reducedMotion,
          emulateInteractions: true,
        });
        doc.head.appendChild(fixtureStyle);
      }

      const userStyle = doc.createElement("style");
      userStyle.dataset["cappyoStyle"] = "user";
      userStyle.textContent = specializeCssForScenario(msg.css, {
        colorScheme,
        reducedMotion,
        emulateInteractions: true,
      });
      doc.head.appendChild(userStyle);

      // Force synchronous layout flush and finish any animations before measuring
      doc.body.getBoundingClientRect();
      if (typeof doc.getAnimations === "function") {
        for (const anim of doc.getAnimations()) {
          anim.finish();
        }
      }
      doc.body.getBoundingClientRect();

      const scenarioResults = evaluateCssScenarioInDocument(
        doc,
        win,
        scenario,
        includeScenarioLabel,
      );
      allResults.push(...scenarioResults);
    } finally {
      evalIframe.remove();
    }
  }

  const passed = allResults.length > 0 && allResults.every((item) => item.passed);
  return { passed, caseResults: allResults };
}

previewRoot?.addEventListener("submit", (event) => {
  event.preventDefault();
  setStatusNotice("Envio simulado localmente na prévia (nenhum dado foi enviado pela rede).");
});

previewRoot?.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const link = target.closest("a[href]");
  if (!link) {
    return;
  }
  const href = link.getAttribute("href") ?? "";
  if (href.startsWith("#")) {
    event.preventDefault();
    const anchorId = href.slice(1);
    if (!anchorId) {
      return;
    }
    const destination = document.getElementById(anchorId);
    if (destination) {
      if (!destination.hasAttribute("tabindex")) {
        destination.setAttribute("tabindex", "-1");
      }
      destination.scrollIntoView({ behavior: "instant", block: "start" });
      destination.focus({ preventScroll: true });
    }
    return;
  }
  if (href.startsWith("/courses/")) {
    event.preventDefault();
    setStatusNotice(`Link local verificado: ${href}`);
    return;
  }
  event.preventDefault();
  setStatusNotice("Navegação externa bloqueada na prévia isolada.");
});

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== window.parent) {
    return;
  }
  if (event.origin === window.location.origin || !event.origin || event.origin === "null") {
    return;
  }

  const data = event.data;
  if (isHtmlPreviewMessage(data)) {
    renderHtmlPreview(data.courseId, data.parseMode, data.html);
    return;
  }

  if (isHtmlRunMessage(data)) {
    const startedAt = performance.now();
    renderHtmlPreview(data.courseId, data.parseMode, data.html);
    const evaluation = evaluateDomChecks(data.html, data.parseMode, data.checks, document);
    window.parent.postMessage(
      {
        type: "cappyo:html-result",
        requestId: data.requestId,
        ok: true,
        passed: evaluation.passed,
        caseResults: evaluation.caseResults,
        durationMs: Math.round(performance.now() - startedAt),
      },
      event.origin,
    );
    return;
  }

  if (isCssPreviewMessage(data)) {
    void renderCssPreview(data);
    return;
  }

  if (isCssRunMessage(data)) {
    const startedAt = performance.now();
    const replyOrigin = event.origin;
    void renderCssPreview({
      type: "cappyo:css-preview",
      courseId: data.courseId,
      fixture: data.fixture,
      css: data.css,
      colorScheme: data.colorScheme,
      reducedMotion: data.reducedMotion,
      ...(data.previewWidth !== undefined ? { previewWidth: data.previewWidth } : {}),
    });
    void runCssScenarios(data)
      .then((evaluation) => {
        window.parent.postMessage(
          {
            type: "cappyo:css-result",
            requestId: data.requestId,
            ok: true,
            passed: evaluation.passed,
            caseResults: evaluation.caseResults,
            durationMs: Math.round(performance.now() - startedAt),
          },
          replyOrigin,
        );
      })
      .catch((error: unknown) => {
        window.parent.postMessage(
          {
            type: "cappyo:css-result",
            requestId: data.requestId,
            ok: false,
            passed: false,
            caseResults: [],
            error: error instanceof Error ? error.message : String(error),
            durationMs: Math.round(performance.now() - startedAt),
          },
          replyOrigin,
        );
      });
  }
});

if (window.parent && window.parent !== window) {
  window.parent.postMessage({ type: "cappyo:playground-ready" }, "*");
}
