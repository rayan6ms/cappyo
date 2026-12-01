import type { DomCheckSpec } from "./types";

export interface DomCaseResult {
  label: string;
  passed: boolean;
  actual?: unknown;
  expected?: unknown;
  error?: string;
}

export interface DomEvaluationResult {
  passed: boolean;
  caseResults: DomCaseResult[];
}

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeSrcset(value: string): string {
  return value
    .split(",")
    .map((part) => normalizeWhitespace(part))
    .filter((part) => part.length > 0)
    .join(", ");
}

function normalizeViewportContent(value: string): string {
  return value
    .split(",")
    .map((part) => {
      const trimmed = part.trim();
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex === -1) {
        return trimmed.toLowerCase();
      }
      const key = trimmed.slice(0, eqIndex).trim().toLowerCase();
      const rawVal = trimmed.slice(eqIndex + 1).trim();
      if (key === "initial-scale") {
        const parsed = Number(rawVal);
        if (Number.isFinite(parsed)) {
          return `${key}=${String(parsed)}`;
        }
      }
      return `${key}=${rawVal.toLowerCase()}`;
    })
    .filter((part) => part.length > 0)
    .join(", ");
}

function normalizeAttributeValue(element: Element, attrName: string, rawValue: string): string {
  const lower = attrName.toLowerCase();
  if (lower === "charset" || lower === "lang") {
    return rawValue.trim().toLowerCase();
  }
  if (lower === "srcset") {
    return normalizeSrcset(rawValue);
  }
  if (
    lower === "content" &&
    element.tagName.toLowerCase() === "meta" &&
    element.getAttribute("name")?.trim().toLowerCase() === "viewport"
  ) {
    return normalizeViewportContent(rawValue);
  }
  return rawValue;
}

function isEffectivelyDisabled(element: Element): boolean {
  if (element.hasAttribute("disabled")) {
    return true;
  }
  let ancestor = element.parentElement;
  while (ancestor) {
    if (ancestor.tagName.toLowerCase() === "fieldset" && ancestor.hasAttribute("disabled")) {
      const firstLegend = ancestor.querySelector(":scope > legend");
      if (!firstLegend || !firstLegend.contains(element)) {
        return true;
      }
    }
    ancestor = ancestor.parentElement;
  }
  return false;
}

function getControlValue(element: Element): string | undefined {
  if (
    "value" in element &&
    typeof element.value === "string" &&
    ["input", "textarea", "select", "option", "button"].includes(element.tagName.toLowerCase())
  ) {
    return element.value;
  }
  return undefined;
}

function getAssociatedLabelTexts(element: Element): string[] | undefined {
  let labels: NodeListOf<HTMLLabelElement> | null = null;
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLButtonElement ||
    element instanceof HTMLMeterElement ||
    element instanceof HTMLOutputElement ||
    element instanceof HTMLProgressElement
  ) {
    labels = element.labels;
  } else {
    return undefined;
  }
  if (!labels) {
    return [];
  }
  const texts: string[] = [];
  for (const label of Array.from(labels)) {
    if (!Object.is(label.control, element)) {
      continue;
    }
    texts.push(normalizeWhitespace(label.textContent ?? ""));
  }
  return texts;
}

function createParsedDom(
  html: string,
  parseMode: "fragment" | "document",
  ownerDocument: Document,
): { doc: Document; queryRoot: ParentNode } {
  if (parseMode === "document") {
    const parser = new DOMParser();
    const parsedDoc = parser.parseFromString(html, "text/html");
    return { doc: parsedDoc, queryRoot: parsedDoc };
  }

  const template = ownerDocument.createElement("template");
  template.innerHTML = html;
  const sandboxDoc = ownerDocument.implementation.createHTMLDocument("");
  sandboxDoc.body.appendChild(sandboxDoc.importNode(template.content, true));
  return { doc: sandboxDoc, queryRoot: sandboxDoc.body };
}

function evaluateSingleCheck(
  check: DomCheckSpec,
  doc: Document,
  queryRoot: ParentNode,
): DomCaseResult {
  if (check.doctype !== undefined) {
    const actualDoctype = doc.doctype?.name?.toLowerCase() ?? null;
    const expectedDoctype = check.doctype.toLowerCase();
    const passed = actualDoctype === expectedDoctype;
    return {
      label: check.label,
      passed,
      expected: `<!DOCTYPE ${check.doctype}>`,
      actual: actualDoctype ? `<!DOCTYPE ${actualDoctype}>` : "ausente",
      ...(passed ? {} : { error: `Esperava <!DOCTYPE ${check.doctype}> no início do documento.` }),
    };
  }

  const selector = check.selector;
  if (!selector) {
    return {
      label: check.label,
      passed: false,
      error: "Verificação sem seletor ou doctype definido.",
    };
  }

  let matched: Element[];
  try {
    matched = Array.from(queryRoot.querySelectorAll(selector));
  } catch (error: unknown) {
    return {
      label: check.label,
      passed: false,
      error: error instanceof Error ? error.message : "Seletor CSS inválido.",
    };
  }

  const expectedCount =
    check.count !== undefined ? check.count : check.texts !== undefined ? check.texts.length : 1;

  if (matched.length !== expectedCount) {
    return {
      label: check.label,
      passed: false,
      expected: expectedCount,
      actual: matched.length,
      error:
        expectedCount === 0
          ? `Esperava nenhum elemento para "${selector}", mas encontrou ${String(matched.length)}.`
          : `Esperava ${String(expectedCount)} elemento(s) para "${selector}", mas encontrou ${String(matched.length)}.`,
    };
  }

  if (expectedCount === 0) {
    return {
      label: check.label,
      passed: true,
    };
  }

  if (check.texts !== undefined) {
    const actualTexts = matched.map((el) => normalizeWhitespace(el.textContent ?? ""));
    const expectedTexts = check.texts.map((item) => normalizeWhitespace(item));
    const textsMatch =
      actualTexts.length === expectedTexts.length &&
      actualTexts.every((item, idx) => item === expectedTexts[idx]);
    if (!textsMatch) {
      return {
        label: check.label,
        passed: false,
        expected: expectedTexts,
        actual: actualTexts,
        error: `Textos encontrados (${JSON.stringify(actualTexts)}) diferem do esperado (${JSON.stringify(expectedTexts)}).`,
      };
    }
  }

  const element = matched[0];
  if (!element) {
    return {
      label: check.label,
      passed: true,
    };
  }

  if (check.text !== undefined) {
    const actualText = normalizeWhitespace(element.textContent ?? "");
    const expectedText = normalizeWhitespace(check.text);
    if (actualText !== expectedText) {
      return {
        label: check.label,
        passed: false,
        expected: expectedText,
        actual: actualText,
        error: `Texto esperado: "${expectedText}". Obtido: "${actualText}".`,
      };
    }
  }

  if (check.attributes !== undefined) {
    for (const [attrName, expectedValue] of Object.entries(check.attributes)) {
      if (expectedValue === true) {
        if (!element.hasAttribute(attrName)) {
          return {
            label: check.label,
            passed: false,
            expected: `${attrName} presente`,
            actual: "ausente",
            error: `O atributo "${attrName}" deve estar presente.`,
          };
        }
        continue;
      }

      if (expectedValue === null || expectedValue === false) {
        if (element.hasAttribute(attrName)) {
          return {
            label: check.label,
            passed: false,
            expected: `${attrName} ausente`,
            actual: element.getAttribute(attrName),
            error: `O atributo "${attrName}" não deve estar presente.`,
          };
        }
        continue;
      }

      const rawActual = element.getAttribute(attrName);
      if (rawActual === null) {
        return {
          label: check.label,
          passed: false,
          expected: expectedValue,
          actual: null,
          error: `Atributo "${attrName}" ausente; esperava "${expectedValue}".`,
        };
      }

      const normActual = normalizeAttributeValue(element, attrName, rawActual);
      const normExpected = normalizeAttributeValue(element, attrName, expectedValue);
      if (normActual !== normExpected) {
        return {
          label: check.label,
          passed: false,
          expected: expectedValue,
          actual: rawActual,
          error: `Atributo "${attrName}" esperado: "${expectedValue}". Obtido: "${rawActual}".`,
        };
      }
    }
  }

  if (check.associatedLabels !== undefined) {
    const actualLabels = getAssociatedLabelTexts(element) ?? [];
    const expectedLabels = check.associatedLabels.map((item) => normalizeWhitespace(item));
    const labelsMatch =
      actualLabels.length === expectedLabels.length &&
      actualLabels.every((item, idx) => item === expectedLabels[idx]);
    if (!labelsMatch) {
      return {
        label: check.label,
        passed: false,
        expected: expectedLabels,
        actual: actualLabels,
        error: `Rótulos associados esperados: ${JSON.stringify(expectedLabels)}. Obtidos: ${JSON.stringify(actualLabels)}.`,
      };
    }
  }

  if (check.enabled !== undefined) {
    const actualEnabled = !isEffectivelyDisabled(element);
    if (actualEnabled !== check.enabled) {
      return {
        label: check.label,
        passed: false,
        expected: check.enabled,
        actual: actualEnabled,
        error: check.enabled
          ? "O controle precisa estar habilitado (verifique atributos disabled e fieldset)."
          : "O controle deveria estar desabilitado.",
      };
    }
  }

  if (check.value !== undefined) {
    const actualValue = getControlValue(element);
    if (actualValue !== check.value) {
      return {
        label: check.label,
        passed: false,
        expected: check.value,
        actual: actualValue,
        error: `Valor esperado do controle: ${JSON.stringify(check.value)}. Obtido: ${JSON.stringify(actualValue)}.`,
      };
    }
  }

  if (check.after !== undefined) {
    const referenceEl = queryRoot.querySelector(check.after);
    if (!referenceEl) {
      return {
        label: check.label,
        passed: false,
        error: `Elemento de referência "${check.after}" não encontrado para verificar a ordem.`,
      };
    }
    const position = referenceEl.compareDocumentPosition(element);
    const isAfter = Boolean(position & 4);
    if (!isAfter) {
      return {
        label: check.label,
        passed: false,
        error: `O elemento "${selector}" deve aparecer depois de "${check.after}" na ordem do documento.`,
      };
    }
  }

  return {
    label: check.label,
    passed: true,
  };
}

export function evaluateDomChecks(
  html: string,
  parseMode: "fragment" | "document",
  checks: DomCheckSpec[],
  ownerDocument: Document = document,
): DomEvaluationResult {
  const { doc, queryRoot } = createParsedDom(html, parseMode, ownerDocument);
  const caseResults = checks.map((check) => evaluateSingleCheck(check, doc, queryRoot));
  const passed = caseResults.length > 0 && caseResults.every((item) => item.passed);
  return { passed, caseResults };
}

function rewriteFixtureUrl(rawUrl: string, fixtureBasePath: string): string {
  const trimmed = rawUrl.trim();
  if (/^javascript:/i.test(trimmed) || /^vbscript:/i.test(trimmed)) {
    return "#";
  }
  if (trimmed.startsWith("./fixtures/")) {
    return `${fixtureBasePath}${trimmed.slice("./fixtures/".length)}`;
  }
  if (trimmed.startsWith("fixtures/")) {
    return `${fixtureBasePath}${trimmed.slice("fixtures/".length)}`;
  }
  return trimmed;
}

function rewriteSrcsetUrls(rawSrcset: string, fixtureBasePath: string): string {
  return rawSrcset
    .split(",")
    .map((candidate) => {
      const trimmed = candidate.trim();
      if (!trimmed) {
        return "";
      }
      const parts = trimmed.split(/\s+/);
      const url = parts[0] ?? "";
      const descriptor = parts.slice(1).join(" ");
      const rewritten = rewriteFixtureUrl(url, fixtureBasePath);
      return descriptor ? `${rewritten} ${descriptor}` : rewritten;
    })
    .filter((item) => item.length > 0)
    .join(", ");
}

const FORBIDDEN_PREVIEW_TAGS = new Set(["script", "iframe", "object", "embed", "base"]);

export function sanitizePreviewMarkup(
  rawHtml: string,
  parseMode: "fragment" | "document",
  fixtureBasePath: string,
  ownerDocument: Document = document,
): string {
  const { doc } = createParsedDom(rawHtml, parseMode, ownerDocument);
  const container = doc.body;

  for (const el of Array.from(container.querySelectorAll("*"))) {
    const tag = el.tagName.toLowerCase();
    if (FORBIDDEN_PREVIEW_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === "src" || name === "href" || name === "action" || name === "formaction") {
        el.setAttribute(attr.name, rewriteFixtureUrl(attr.value, fixtureBasePath));
      } else if (name === "srcset") {
        el.setAttribute(attr.name, rewriteSrcsetUrls(attr.value, fixtureBasePath));
      }
    }
  }

  return container.innerHTML;
}
