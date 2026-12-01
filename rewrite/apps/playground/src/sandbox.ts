import { evaluateDomChecks, sanitizePreviewMarkup } from "@cappyo/content-build/dom";
import type { DomCheckSpec } from "@cappyo/content-build/types";

interface PreviewMessage {
  type: "cappyo:html-preview";
  courseId: string;
  parseMode: "fragment" | "document";
  html: string;
}

interface RunMessage {
  type: "cappyo:html-run";
  requestId: string;
  courseId: string;
  parseMode: "fragment" | "document";
  html: string;
  checks: DomCheckSpec[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isParseMode(value: unknown): value is "fragment" | "document" {
  return value === "fragment" || value === "document";
}

function isPreviewMessage(value: unknown): value is PreviewMessage {
  return (
    isRecord(value) &&
    value["type"] === "cappyo:html-preview" &&
    typeof value["courseId"] === "string" &&
    isParseMode(value["parseMode"]) &&
    typeof value["html"] === "string"
  );
}

function isRunMessage(value: unknown): value is RunMessage {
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

function renderPreview(courseId: string, parseMode: "fragment" | "document", html: string): void {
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
  if (isPreviewMessage(data)) {
    renderPreview(data.courseId, data.parseMode, data.html);
    return;
  }

  if (isRunMessage(data)) {
    const startedAt = performance.now();
    renderPreview(data.courseId, data.parseMode, data.html);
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
  }
});

if (window.parent && window.parent !== window) {
  window.parent.postMessage({ type: "cappyo:playground-ready" }, "*");
}
