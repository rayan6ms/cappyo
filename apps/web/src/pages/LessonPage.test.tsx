import type { PublicCatalog, PublicLessonDocument } from "@cappyo/content-build/types";
import { createRouter, memoryHistory } from "@solidjs/router";
import { render } from "@solidjs/web";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, test, vi } from "vitest";
import HtmlPreviewFrame from "../components/HtmlPreviewFrame";
import LessonPage from "./LessonPage";

const MOCK_CATALOG: PublicCatalog = {
  schemaVersion: 1,
  courses: [
    {
      id: "javascript",
      version: 1,
      title: "JavaScript do zero à prática",
      description: "Aprenda JavaScript na prática.",
      locale: "pt-BR",
      language: "javascript",
      mode: "practice",
      prerequisites: [],
      runner: { id: "quickjs" },
      modules: [
        {
          id: "mod-01",
          title: "Fundamentos",
          description: "Primeiros passos",
          level: "iniciante",
          lessonCount: 1,
          exerciseCount: 2,
          lessons: [
            {
              id: "js-01",
              version: 1,
              title: "Variáveis e constantes",
              objective: "Entenda let e const.",
              position: 1,
              kind: "lesson",
              skills: [],
              requires: [],
              exerciseCount: 2,
              hasServerCheckpoint: false,
              assetPath: "/content/courses/javascript/lessons/js-01.json",
            },
          ],
        },
      ],
    },
  ],
};

const MOCK_LESSON: PublicLessonDocument = {
  schemaVersion: 1,
  courseId: "javascript",
  courseVersion: 1,
  moduleId: "mod-01",
  id: "js-01",
  version: 1,
  position: 1,
  title: "Variáveis e constantes",
  objective: "Entenda let e const na prática.",
  skills: [],
  kind: "lesson",
  requires: [],
  runner: { id: "quickjs" },
  fixtures: [],
  explanationHtml: "<p>Use <code>const</code> quando o valor não muda.</p>",
  exercises: [
    {
      id: "ex-mc",
      version: 1,
      type: "multiple-choice",
      title: "Escolha a declaração",
      question: "Qual palavra-chave cria uma constante?",
      gradingScope: "practice",
      options: [
        { id: "a", label: "var", value: "var" },
        { id: "b", label: "const", value: "const" },
        { id: "c", label: "def", value: "def" },
        { id: "d", label: "val", value: "val" },
      ],
      practiceCheck: {
        correctOptionId: "b",
      },
      hint: "Começa com a letra c.",
      workedSolution: {
        explanation: "Em JavaScript usamos const para constantes.",
        answer: "const",
      },
    },
    {
      id: "ex-text",
      version: 1,
      type: "text-completion",
      title: "Complete a palavra",
      question: "Complete a declaração mutável.",
      gradingScope: "practice",
      content: "Use {{blank}} quando precisar reatribuir o valor.",
      caseSensitive: false,
      practiceCheck: {
        answer: "let",
        acceptedAnswers: ["let"],
        caseSensitive: false,
      },
    },
  ],
};

let dispose: (() => void) | undefined;
let container: HTMLDivElement | undefined;

function mountLesson() {
  container = document.createElement("div");
  document.body.append(container);
  const TestRouter = createRouter({
    routes: [
      {
        path: "/cursos/:courseId/licoes/:lessonId",
        component: LessonPage,
      },
    ],
    history: memoryHistory("/cursos/javascript/licoes/js-01"),
  });
  dispose = render(() => <TestRouter>{(props) => props.children}</TestRouter>, container);
  return container;
}

afterEach(() => {
  dispose?.();
  dispose = undefined;
  container?.remove();
  container = undefined;
  vi.restoreAllMocks();
});

describe("Focused LessonPage Phase 1 interactions", () => {
  test("guards empty submit, supports RadioGroup + keyboard shortcuts, gates worked solution, and opens Guide Drawer", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/content/catalog.json")) {
        return Promise.resolve(
          new Response(JSON.stringify(MOCK_CATALOG), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.includes("/js-01.json")) {
        return Promise.resolve(
          new Response(JSON.stringify(MOCK_LESSON), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });

    const root = mountLesson();
    await vi.waitFor(() => {
      expect(root.querySelector("h1")?.textContent).toBe("Variáveis e constantes");
    });
    await settle();
    expect(root.querySelector('nav[aria-label="Trilha de navegação"]')).toBeNull();
    expect(root.querySelector('[data-testid="draft-status"]')).toBeNull();

    const dock = root.querySelector<HTMLElement>('[data-testid="lesson-action-dock"]');
    expect(dock).not.toBeNull();

    const verifyBtn = Array.from(dock!.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "Verificar",
    );
    expect(verifyBtn).toBeDefined();
    expect(verifyBtn?.disabled).toBe(true);

    const heartsBefore = root.querySelector(".cappy-lesson-hearts")?.textContent?.trim();
    expect(heartsBefore).toBe("5");

    // Worked solution must be hidden before any attempt
    expect(root.textContent).not.toContain("Ver solução comentada");

    // RadioGroup rendered via @ui-sdk/solid/radio
    const radioGroup = root.querySelector('[role="radiogroup"]');
    expect(radioGroup).not.toBeNull();
    const radios = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(radios).toHaveLength(4);

    // Shortcut "1" selects wrong option "var"
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    await settle();

    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    expect(verifyBtn?.disabled).toBe(false);

    // Verify wrong answer via Ctrl+Enter
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }),
    );
    await settle();

    const wrongFeedback = root.querySelector('[data-testid="exercise-feedback"]');
    expect(wrongFeedback).not.toBeNull();
    expect(root.querySelector(".cappy-lesson-hearts")?.textContent?.trim()).toBe("4");
    await vi.waitFor(() => {
      expect(root.textContent).toContain("Ver solução comentada");
    });

    // Shortcut "2" selects correct option "const" (and clears stale error feedback)
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    await settle();
    expect(radios[1]?.getAttribute("aria-checked")).toBe("true");

    // Verify correct answer via Ctrl+Enter
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }),
    );
    await settle();

    expect(dock?.classList.contains("is-correct")).toBe(true);

    // Press Enter after feedback to advance to exercise 2
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settle();

    expect(root.textContent).toContain("Complete a frase");
    const blankInput = root.querySelector<HTMLInputElement>("input.cappy-blank-input");
    expect(blankInput).not.toBeNull();

    // Open Lesson Guide Drawer via GUIA button
    const guideBtn = Array.from(root.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Guia"),
    );
    expect(guideBtn).toBeDefined();
    guideBtn?.click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-slot="drawer-content"]')).not.toBeNull();
    });
    await settle();

    const drawerContent = document.querySelector('[data-slot="drawer-content"]');
    expect(drawerContent).not.toBeNull();
    expect(drawerContent?.textContent).toContain("Guia da lição");
    expect(drawerContent?.textContent).toContain("Use const quando o valor não muda.");
  });

  test("renders UI SDK SegmentedControl groups in HtmlPreviewFrame CSS mode", async () => {
    container = document.createElement("div");
    document.body.append(container);

    dispose = render(
      () => (
        <HtmlPreviewFrame
          courseId="css"
          mode="css"
          css=".box { color: red; }"
          cssFixture={{ html: '<div class="box">Olá</div>' }}
        />
      ),
      container,
    );
    await settle();

    const controls = container.querySelector('[data-testid="css-preview-controls"]');
    expect(controls).not.toBeNull();
    expect(container.textContent).not.toContain("CSP");

    const groups = controls!.querySelectorAll('[data-slot="segmented-control"]');
    expect(groups).toHaveLength(3);

    const width360 = Array.from(
      controls!.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ).find((btn) => btn.textContent?.trim() === "360px");
    expect(width360).toBeDefined();
    expect(width360?.getAttribute("aria-checked")).toBe("false");

    width360?.click();
    await settle();

    expect(width360?.getAttribute("aria-checked")).toBe("true");
  });
});
