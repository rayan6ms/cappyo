import type { PublicCatalogModule } from "@cappyo/content-build/types";
import { render } from "@solidjs/web";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, test } from "vitest";
import { ModuleJourneySection } from "./ModuleJourneySection";

const SAMPLE_MODULE: PublicCatalogModule = {
  id: "js-fundamentos",
  title: "Fundamentos",
  description: "Variáveis, tipos e expressões básicas.",
  level: "beginner",
  lessonCount: 2,
  exerciseCount: 7,
  lessons: [
    {
      id: "js-fundamentos-01",
      version: 1,
      position: 1,
      title: "Variáveis e constantes",
      objective: "Declarar valores com let e const.",
      skills: ["variaveis"],
      kind: "lesson",
      requires: [],
      exerciseCount: 4,
      hasServerCheckpoint: false,
      assetPath: "lessons/javascript/js-fundamentos-01.json",
    },
    {
      id: "js-fundamentos-05",
      version: 1,
      position: 5,
      title: "Desafio de revisão",
      objective: "Combinar variáveis e operadores em um problema prático.",
      skills: ["revisao"],
      kind: "challenge",
      requires: ["js-fundamentos-01"],
      exerciseCount: 3,
      hasServerCheckpoint: false,
      assetPath: "lessons/javascript/js-fundamentos-05.json",
    },
  ],
};

let dispose: (() => void) | undefined;
let container: HTMLDivElement | undefined;

function mountSection(courseId = "javascript") {
  container = document.createElement("div");
  document.body.append(container);
  dispose = render(
    () => (
      <ModuleJourneySection
        courseId={courseId}
        module={SAMPLE_MODULE}
        moduleIndex={0}
        firstLessonIndex={0}
        currentLessonId="js-fundamentos-01"
        progressMap={{}}
      />
    ),
    container,
  );
  return container;
}

afterEach(() => {
  dispose?.();
  dispose = undefined;
  container?.remove();
  container = undefined;
});

describe("ModuleJourneySection shared path popover", () => {
  test("opens shared popover for each puck, switches payload cleanly, and restores focus on Escape", async () => {
    const root = mountSection("javascript");
    await settle();

    const firstPuck = root.querySelector<HTMLButtonElement>(
      'button[data-lesson-id="js-fundamentos-01"]',
    );
    const secondPuck = root.querySelector<HTMLButtonElement>(
      'button[data-lesson-id="js-fundamentos-05"]',
    );
    expect(firstPuck).not.toBeNull();
    expect(secondPuck).not.toBeNull();
    expect(firstPuck?.getAttribute("data-node-status")).toBe("current");
    expect(secondPuck?.getAttribute("data-node-kind")).toBe("challenge");
    expect(document.querySelector('[data-testid="path-node-popover"]')).toBeNull();

    firstPuck?.focus();
    firstPuck?.click();
    await settle();

    const popover = document.querySelector<HTMLElement>('[data-testid="path-node-popover"]');
    expect(popover).not.toBeNull();
    expect(popover?.textContent).toContain("Variáveis e constantes");
    expect(popover?.textContent).toContain("Declarar valores com let e const.");
    expect(popover?.textContent).toContain("+20 XP");
    const cta = popover?.querySelector<HTMLAnchorElement>('[data-testid="path-node-cta"]');
    expect(cta?.getAttribute("href")).toBe("/cursos/javascript/licoes/js-fundamentos-01");
    expect(cta?.textContent).toContain("Começar");

    secondPuck?.focus();
    secondPuck?.click();
    await settle();

    const updatedPopover = document.querySelector<HTMLElement>('[data-testid="path-node-popover"]');
    expect(updatedPopover?.textContent).toContain("Desafio do módulo");
    expect(updatedPopover?.textContent).toContain("Desafio de revisão");
    expect(updatedPopover?.textContent).toContain("+15 XP");
    const updatedCta = updatedPopover?.querySelector<HTMLAnchorElement>(
      '[data-testid="path-node-cta"]',
    );
    expect(updatedCta?.getAttribute("href")).toBe("/cursos/javascript/licoes/js-fundamentos-05");

    updatedCta?.focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();

    expect(document.querySelector('[data-testid="path-node-popover"]')).toBeNull();
    expect(document.activeElement).toBe(secondPuck);
  });

  test("renders universal module banner action (Lab link for SQL, Guia popover for other courses)", async () => {
    const jsRoot = mountSection("javascript");
    await settle();
    expect(jsRoot.querySelector('a.cappy-module-action[href="/laboratorio"]')).toBeNull();
    const guideTrigger = jsRoot.querySelector<HTMLButtonElement>("button.cappy-module-action");
    expect(guideTrigger).not.toBeNull();

    dispose?.();
    container?.remove();

    const sqlRoot = mountSection("sql");
    await settle();
    expect(sqlRoot.querySelector('a.cappy-module-action[href="/laboratorio"]')).not.toBeNull();
  });
});
