import type { DomCaseResult } from "./domContract";
import type { CssAssertionSpec, CssInteractionSpec, CssScenarioSpec } from "./types";

export const CSS_COURSE_BASE_STYLES = `html {
  font-size: 16px;
}

body {
  margin: 0;
  font-family: system-ui, sans-serif;
  color: #111827;
  background: #ffffff;
}`;

export interface CssSpecializationOptions {
  colorScheme: "light" | "dark";
  reducedMotion: "no-preference" | "reduce";
  emulateInteractions: boolean;
}

const RECT_TOLERANCE_PX = 0.5;

function stripCssComments(css: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < css.length) {
    const ch = css[i] ?? "";
    const next = css[i + 1] ?? "";
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < css.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) {
        break;
      }
      i = end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function findMatchingBrace(css: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < css.length; i += 1) {
    const ch = css[i] ?? "";
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let parenDepth = 0;
  let quote: string | null = null;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? "";
    if (quote) {
      current += ch;
      if (ch === "\\" && i + 1 < input.length) {
        current += input[i + 1] ?? "";
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
    } else if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
    } else if (ch === "," && parenDepth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

function replaceLightDarkFunctions(css: string, colorScheme: "light" | "dark"): string {
  const marker = "light-dark(";
  let result = "";
  let cursor = 0;
  while (cursor < css.length) {
    const lowerSlice = css.slice(cursor).toLowerCase();
    const relIdx = lowerSlice.indexOf(marker);
    if (relIdx === -1) {
      result += css.slice(cursor);
      break;
    }
    const startIdx = cursor + relIdx;
    result += css.slice(cursor, startIdx);
    const argsStart = startIdx + marker.length;
    let depth = 1;
    let endIdx = -1;
    for (let i = argsStart; i < css.length; i += 1) {
      const ch = css[i];
      if (ch === "(") {
        depth += 1;
      } else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx === -1) {
      result += css.slice(startIdx);
      break;
    }
    const args = splitTopLevelCommas(css.slice(argsStart, endIdx));
    if (args.length === 2) {
      result += colorScheme === "dark" ? (args[1] ?? "") : (args[0] ?? "");
    } else {
      result += css.slice(startIdx, endIdx + 1);
    }
    cursor = endIdx + 1;
  }
  return result;
}

function evaluateMediaCondition(
  condition: string,
  options: CssSpecializationOptions,
): { status: "always" | "never" | "keep"; rewritten?: string } {
  const branches = splitTopLevelCommas(condition);
  const keptBranches: string[] = [];

  for (const branch of branches) {
    const terms = branch
      .split(/\band\b/i)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    let branchImpossible = false;
    const remainingTerms: string[] = [];

    for (const term of terms) {
      const schemeMatch = term.match(/^\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)$/i);
      if (schemeMatch) {
        const expectedScheme = schemeMatch[1]?.toLowerCase();
        if (expectedScheme !== options.colorScheme) {
          branchImpossible = true;
          break;
        }
        continue;
      }

      const motionMatch = term.match(
        /^\(\s*prefers-reduced-motion\s*:\s*(reduce|no-preference)\s*\)$/i,
      );
      if (motionMatch) {
        const expectedMotion = motionMatch[1]?.toLowerCase();
        if (expectedMotion !== options.reducedMotion) {
          branchImpossible = true;
          break;
        }
        continue;
      }

      remainingTerms.push(term);
    }

    if (branchImpossible) {
      continue;
    }

    if (remainingTerms.length === 0) {
      return { status: "always" };
    }
    keptBranches.push(remainingTerms.join(" and "));
  }

  if (keptBranches.length === 0) {
    return { status: "never" };
  }
  return { status: "keep", rewritten: keptBranches.join(", ") };
}

function rewriteSelectorPseudoClasses(selector: string): string {
  return selector
    .replace(/:focus-visible\b/gi, "[data-cappyo-focus-visible]")
    .replace(/:focus(?![-\w])/gi, "[data-cappyo-focus]")
    .replace(/:hover\b/gi, "[data-cappyo-hover]");
}

function transformCssBlock(css: string, options: CssSpecializationOptions): string {
  let out = "";
  let i = 0;

  while (i < css.length) {
    // Skip leading whitespace
    const wsStart = i;
    while (i < css.length && /\s/.test(css[i] ?? "")) {
      i += 1;
    }
    out += css.slice(wsStart, i);
    if (i >= css.length) {
      break;
    }

    // Find next top-level `{` or `;`
    let quote: string | null = null;
    let delimIdx = -1;
    for (let j = i; j < css.length; j += 1) {
      const ch = css[j] ?? "";
      if (quote) {
        if (ch === "\\") {
          j += 1;
          continue;
        }
        if (ch === quote) {
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === "{" || ch === ";") {
        delimIdx = j;
        break;
      }
    }

    if (delimIdx === -1) {
      out += css.slice(i);
      break;
    }

    if (css[delimIdx] === ";") {
      // Plain declaration or single-line at-rule (e.g. `@import` or `color: red;`)
      const stmt = css.slice(i, delimIdx + 1);
      out += replaceLightDarkFunctions(stmt, options.colorScheme);
      i = delimIdx + 1;
      continue;
    }

    // Found a `{ ... }` block
    const prelude = css.slice(i, delimIdx).trim();
    const closeIdx = findMatchingBrace(css, delimIdx);
    if (closeIdx === -1) {
      out += css.slice(i);
      break;
    }
    const inner = css.slice(delimIdx + 1, closeIdx);
    i = closeIdx + 1;

    if (/^@media\b/i.test(prelude)) {
      const condition = prelude.slice("@media".length).trim();
      const evaluated = evaluateMediaCondition(condition, options);
      if (evaluated.status === "never") {
        continue;
      }
      const transformedInner = transformCssBlock(inner, options);
      if (evaluated.status === "always") {
        out += transformedInner;
      } else {
        out += `@media ${evaluated.rewritten ?? condition} {${transformedInner}}`;
      }
      continue;
    }

    if (/^@(?:container|supports|layer|scope)\b/i.test(prelude)) {
      const transformedInner = transformCssBlock(inner, options);
      out += `${prelude} {${transformedInner}}`;
      continue;
    }

    if (prelude.startsWith("@")) {
      out += `${prelude} {${replaceLightDarkFunctions(inner, options.colorScheme)}}`;
      continue;
    }

    // Standard style rule (may also contain nested @media or nested selectors)
    const nextSelector = options.emulateInteractions
      ? rewriteSelectorPseudoClasses(prelude)
      : prelude;
    const transformedInner = transformCssBlock(inner, options);
    out += `${nextSelector} {${transformedInner}}`;
  }

  return out;
}

export function specializeCssForScenario(
  rawCss: string,
  options: CssSpecializationOptions,
): string {
  const withoutComments = stripCssComments(rawCss);
  return transformCssBlock(withoutComments, options);
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface InteractionElementLike {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

interface InteractionDocumentLike {
  querySelector(selector: string): InteractionElementLike | null;
  querySelectorAll(selector: string): ArrayLike<InteractionElementLike>;
}

export function applyScenarioInteractions(
  doc: InteractionDocumentLike,
  interactions: CssInteractionSpec[] | undefined,
): void {
  if (!interactions || interactions.length === 0) {
    return;
  }

  let tabIndex = -1;
  const clearFocus = (): void => {
    for (const el of Array.from(
      doc.querySelectorAll("[data-cappyo-focus], [data-cappyo-focus-visible]"),
    )) {
      el.removeAttribute("data-cappyo-focus");
      el.removeAttribute("data-cappyo-focus-visible");
    }
  };
  const clearHover = (): void => {
    for (const el of Array.from(doc.querySelectorAll("[data-cappyo-hover]"))) {
      el.removeAttribute("data-cappyo-hover");
    }
  };

  for (const interaction of interactions) {
    if (interaction.action === "tab") {
      const focusables = Array.from(doc.querySelectorAll(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        continue;
      }
      tabIndex = (tabIndex + 1) % focusables.length;
      const target = focusables[tabIndex];
      if (!target) {
        continue;
      }
      clearFocus();
      target.setAttribute("data-cappyo-focus", "true");
      target.setAttribute("data-cappyo-focus-visible", "true");
      continue;
    }

    if (interaction.action === "click" && interaction.selector) {
      const target = doc.querySelector(interaction.selector);
      clearFocus();
      clearHover();
      if (target) {
        target.setAttribute("data-cappyo-focus", "true");
        target.setAttribute("data-cappyo-hover", "true");
      }
      continue;
    }

    if (interaction.action === "hover" && interaction.selector) {
      const target = doc.querySelector(interaction.selector);
      clearHover();
      if (target) {
        target.setAttribute("data-cappyo-hover", "true");
      }
    }
  }
}

function normalizeStyleValue(prop: string, value: string): string {
  const trimmed = value.trim();
  if (prop.startsWith("--")) {
    return trimmed.toLowerCase();
  }
  return trimmed.replace(/\s+/g, " ");
}

function evaluateSingleCssAssertion(
  doc: Document,
  win: Window,
  check: CssAssertionSpec,
  labelPrefix: string,
): DomCaseResult {
  const fullLabel = labelPrefix ? `${labelPrefix} — ${check.label}` : check.label;
  let matched: Element[];
  try {
    matched = Array.from(doc.querySelectorAll(check.selector));
  } catch (error: unknown) {
    return {
      label: fullLabel,
      passed: false,
      error: error instanceof Error ? error.message : "Seletor CSS inválido.",
    };
  }

  if (matched.length !== 1) {
    return {
      label: fullLabel,
      passed: false,
      expected: 1,
      actual: matched.length,
      error: `Esperava 1 elemento para "${check.selector}", mas encontrou ${String(matched.length)}.`,
    };
  }

  const element = matched[0];
  if (!element) {
    return {
      label: fullLabel,
      passed: false,
      error: `Elemento "${check.selector}" não encontrado.`,
    };
  }

  if (check.style !== undefined) {
    const computed = win.getComputedStyle(element);
    for (const [prop, expectedRaw] of Object.entries(check.style)) {
      const actualRaw = computed.getPropertyValue(prop).trim();
      const actualNorm = normalizeStyleValue(prop, actualRaw);
      const expectedNorm = normalizeStyleValue(prop, expectedRaw);
      if (actualNorm !== expectedNorm) {
        return {
          label: fullLabel,
          passed: false,
          expected: `${prop}: ${expectedRaw}`,
          actual: `${prop}: ${actualRaw || "(vazio)"}`,
          error: `Propriedade "${prop}" esperada: "${expectedRaw}". Obtida: "${actualRaw || "(vazio)"}".`,
        };
      }
    }
  }

  if (check.rect !== undefined) {
    const elRect = element.getBoundingClientRect();
    let offsetX = 0;
    let offsetY = 0;
    if (check.relativeTo !== undefined) {
      const refEl = doc.querySelector(check.relativeTo);
      if (!refEl) {
        return {
          label: fullLabel,
          passed: false,
          error: `Elemento de referência "${check.relativeTo}" não encontrado.`,
        };
      }
      const refRect = refEl.getBoundingClientRect();
      offsetX = refRect.x;
      offsetY = refRect.y;
    }

    const actualCoords: Record<string, number> = {
      width: elRect.width,
      height: elRect.height,
      x: elRect.x - offsetX,
      y: elRect.y - offsetY,
    };

    for (const key of ["width", "height", "x", "y"] as const) {
      const expectedNum = check.rect[key];
      if (expectedNum === undefined) {
        continue;
      }
      const actualNum = actualCoords[key] ?? 0;
      if (Math.abs(actualNum - expectedNum) > RECT_TOLERANCE_PX) {
        return {
          label: fullLabel,
          passed: false,
          expected: `${key} ≈ ${String(expectedNum)}px`,
          actual: `${key} = ${String(Math.round(actualNum * 100) / 100)}px`,
          error: `Medida "${key}" esperada: ${String(expectedNum)}px (±${String(RECT_TOLERANCE_PX)}px). Obtida: ${String(Math.round(actualNum * 100) / 100)}px.`,
        };
      }
    }
  }

  if (check.fitsInline === true) {
    const scrollWidth = element.scrollWidth;
    const clientWidth = element.clientWidth;
    if (scrollWidth > clientWidth + 1) {
      return {
        label: fullLabel,
        passed: false,
        expected: `scrollWidth <= ${String(clientWidth + 1)}px`,
        actual: `scrollWidth = ${String(scrollWidth)}px`,
        error: `O conteúdo excedeu a largura disponível (${String(scrollWidth)}px > ${String(clientWidth)}px).`,
      };
    }
  }

  return {
    label: fullLabel,
    passed: true,
  };
}

export function evaluateCssScenarioInDocument(
  doc: Document,
  win: Window,
  scenario: CssScenarioSpec,
  includeScenarioLabel: boolean,
): DomCaseResult[] {
  const prefix = includeScenarioLabel ? scenario.label : "";
  return scenario.checks.map((check) => evaluateSingleCssAssertion(doc, win, check, prefix));
}
