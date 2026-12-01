import { describe, expect, test } from "vitest";
import { applyScenarioInteractions, specializeCssForScenario } from "./cssContract";

describe("CSS scenario specialization", () => {
  test("specializes prefers-color-scheme and prefers-reduced-motion media queries accurately", () => {
    const input = `
      :root { --bg: #fff; --fg: #111; }
      @media (prefers-color-scheme: dark) {
        :root { --bg: #111827; --fg: #f8fafc; }
      }
      @media (prefers-reduced-motion: no-preference) {
        .acao { transition: translate 160ms ease-out; }
        .acao:hover { translate: 0 -4px; }
      }
      @media (min-width: 600px) and (prefers-color-scheme: dark) {
        .painel { padding: 24px; }
      }
    `;

    const lightNoMotion = specializeCssForScenario(input, {
      colorScheme: "light",
      reducedMotion: "reduce",
      emulateInteractions: true,
    });
    expect(lightNoMotion).not.toContain("#111827");
    expect(lightNoMotion).not.toContain("transition: translate");
    expect(lightNoMotion).not.toContain("padding: 24px");

    const darkWithMotion = specializeCssForScenario(input, {
      colorScheme: "dark",
      reducedMotion: "no-preference",
      emulateInteractions: true,
    });
    expect(darkWithMotion).toContain("--bg: #111827");
    expect(darkWithMotion).toContain("transition: translate 160ms ease-out");
    expect(darkWithMotion).toContain(".acao[data-cappyo-hover]");
    expect(darkWithMotion).toContain("@media (min-width: 600px)");
    expect(darkWithMotion).not.toContain("prefers-color-scheme");
  });

  test("distinguishes :focus-visible from :focus and rewrites light-dark()", () => {
    const input = `
      .acao:focus-visible { outline: 3px solid #1d4ed8; }
      .acao:focus { border-color: #111; }
      .card { background: light-dark(rgb(255, 255, 255), rgb(17, 24, 39)); }
    `;

    const darkCss = specializeCssForScenario(input, {
      colorScheme: "dark",
      reducedMotion: "no-preference",
      emulateInteractions: true,
    });
    expect(darkCss).toContain(".acao[data-cappyo-focus-visible]");
    expect(darkCss).toContain(".acao[data-cappyo-focus]");
    expect(darkCss).toContain("background: rgb(17, 24, 39);");
  });

  test("applies focus-visible on tab and focus+hover (without focus-visible) on pointer click", () => {
    const attrs = new Map<string, string>();
    const fakeButton = {
      setAttribute(name: string, value: string) {
        attrs.set(name, value);
      },
      removeAttribute(name: string) {
        attrs.delete(name);
      },
    };
    const fakeDoc = {
      querySelector(selector: string) {
        return selector === ".acao" ? fakeButton : null;
      },
      querySelectorAll() {
        return [fakeButton];
      },
    };

    applyScenarioInteractions(fakeDoc, [{ action: "tab" }]);
    expect(attrs.get("data-cappyo-focus")).toBe("true");
    expect(attrs.get("data-cappyo-focus-visible")).toBe("true");
    expect(attrs.has("data-cappyo-hover")).toBe(false);

    applyScenarioInteractions(fakeDoc, [{ action: "click", selector: ".acao" }]);
    expect(attrs.get("data-cappyo-focus")).toBe("true");
    expect(attrs.get("data-cappyo-hover")).toBe("true");
    expect(attrs.has("data-cappyo-focus-visible")).toBe(false);
  });
});
