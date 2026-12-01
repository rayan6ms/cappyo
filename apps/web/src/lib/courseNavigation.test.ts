import type { PublicCatalogCourse } from "@cappyo/content-build/types";
import { describe, expect, test } from "vitest";
import {
  findResumeLesson,
  getAdjacentLessons,
  getCourseProgressStats,
  getUnmetPrerequisites,
  type LessonProgressSummary,
} from "./courseNavigation";

const sampleCourse: PublicCatalogCourse = {
  id: "javascript",
  version: 1,
  title: "JavaScript do zero à prática",
  description: "Curso de teste",
  locale: "pt-BR",
  language: "javascript",
  mode: "practice",
  prerequisites: [],
  runner: { id: "quickjs", package: "quickjs-emscripten", version: "0.32.0" },
  modules: [
    {
      id: "js-fundamentos",
      title: "Fundamentos do JavaScript",
      level: "iniciante",
      description: "Módulo 1",
      lessonCount: 2,
      exerciseCount: 8,
      lessons: [
        {
          id: "js-fundamentos-01",
          version: 1,
          position: 1,
          title: "Variáveis e constantes",
          objective: "Obj 1",
          skills: ["declaracoes"],
          kind: "lesson",
          requires: [],
          exerciseCount: 4,
          hasServerCheckpoint: true,
          assetPath: "courses/javascript/lessons/js-fundamentos-01.v1.json",
        },
        {
          id: "js-fundamentos-05",
          version: 1,
          position: 2,
          title: "Desafio de fundamentos",
          objective: "Obj 2",
          skills: ["integracao"],
          kind: "challenge",
          requires: ["js-fundamentos-01"],
          exerciseCount: 4,
          hasServerCheckpoint: false,
          assetPath: "courses/javascript/lessons/js-fundamentos-05.v1.json",
        },
      ],
    },
    {
      id: "js-controle",
      title: "Decisões e repetição",
      level: "iniciante",
      description: "Módulo 2",
      lessonCount: 1,
      exerciseCount: 4,
      lessons: [
        {
          id: "js-controle-01",
          version: 1,
          position: 1,
          title: "Condicionais com if e else",
          objective: "Obj 3",
          skills: ["if-else"],
          kind: "lesson",
          requires: ["js-fundamentos-05"],
          exerciseCount: 4,
          hasServerCheckpoint: false,
          assetPath: "courses/javascript/lessons/js-controle-01.v1.json",
        },
      ],
    },
  ],
};

function completedRecord(updatedAt: string): LessonProgressSummary {
  return {
    completedExerciseIds: ["e1", "e2", "e3", "e4"],
    lastExerciseIndex: 3,
    completedAt: updatedAt,
    updatedAt,
  };
}

describe("courseNavigation", () => {
  test("resumes cleanly across module boundaries when module 1 finishes", () => {
    expect(findResumeLesson(sampleCourse, {})).toMatchObject({
      reason: "start",
      ref: { lesson: { id: "js-fundamentos-01" }, moduleId: "js-fundamentos" },
    });

    const afterModule1: Record<string, LessonProgressSummary> = {
      "javascript:js-fundamentos-01": completedRecord("2026-12-01T10:00:00Z"),
      "javascript:js-fundamentos-05": completedRecord("2026-12-01T10:05:00Z"),
    };

    expect(findResumeLesson(sampleCourse, afterModule1)).toMatchObject({
      reason: "next-incomplete",
      ref: { lesson: { id: "js-controle-01" }, moduleId: "js-controle" },
    });

    expect(getCourseProgressStats(sampleCourse, afterModule1)).toEqual({
      completedLessons: 2,
      totalLessons: 3,
      completedModules: 1,
      totalModules: 2,
    });
  });

  test("prefers the most recently updated in-progress lesson over earlier unstarted lessons", () => {
    const progress: Record<string, LessonProgressSummary> = {
      "javascript:js-fundamentos-01": completedRecord("2026-12-01T10:00:00Z"),
      "javascript:js-controle-01": {
        completedExerciseIds: ["e1", "e2"],
        lastExerciseIndex: 2,
        updatedAt: "2026-12-01T11:00:00Z",
      },
    };

    expect(findResumeLesson(sampleCourse, progress)).toMatchObject({
      reason: "in-progress",
      ref: { lesson: { id: "js-controle-01" } },
    });
  });

  test("computes adjacent lessons across module boundaries and reports unmet prerequisites", () => {
    const adjacent = getAdjacentLessons(sampleCourse, "js-fundamentos-05");
    expect(adjacent.previous).toMatchObject({
      crossesModule: false,
      ref: { lesson: { id: "js-fundamentos-01" } },
    });
    expect(adjacent.next).toMatchObject({
      crossesModule: true,
      ref: { lesson: { id: "js-controle-01" }, moduleTitle: "Decisões e repetição" },
    });

    expect(getUnmetPrerequisites(sampleCourse, "js-controle-01", {})).toEqual([
      {
        id: "js-fundamentos-05",
        title: "Desafio de fundamentos",
        moduleTitle: "Fundamentos do JavaScript",
        href: "/cursos/javascript/licoes/js-fundamentos-05",
      },
    ]);

    expect(
      getUnmetPrerequisites(sampleCourse, "js-controle-01", {
        "javascript:js-fundamentos-05": completedRecord("2026-12-01T10:05:00Z"),
      }),
    ).toEqual([]);
  });
});
