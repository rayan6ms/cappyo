import type {
  PublicCatalogCourse,
  PublicCatalogLesson,
  PublicCatalogModule,
} from "@cappyo/content-build/types";
import { loadAllLessonProgress } from "../storage/guestStore";

export interface LessonProgressSummary {
  completedExerciseIds: string[];
  lastExerciseIndex: number;
  completedAt?: string | null;
  updatedAt: string;
}

export interface CourseLessonRef {
  courseId: string;
  moduleId: string;
  moduleTitle: string;
  moduleLevel: string;
  moduleIndex: number;
  lessonIndexInCourse: number;
  lesson: PublicCatalogLesson;
  href: string;
}

export interface AdjacentLessonRef {
  ref: CourseLessonRef;
  crossesModule: boolean;
}

export interface ResumeTarget {
  ref: CourseLessonRef;
  reason: "in-progress" | "next-incomplete" | "start" | "completed";
}

export interface UnmetPrerequisite {
  id: string;
  title: string;
  moduleTitle: string;
  href: string;
}

export function lessonProgressKey(courseId: string, lessonId: string): string {
  return `${courseId}:${lessonId}`;
}

export async function loadActiveActorProgressMap(
  accountId?: string,
): Promise<Record<string, LessonProgressSummary>> {
  if (accountId) {
    const { loadAllAccountProgress } = await import("../storage/accountStore");
    return loadAllAccountProgress(accountId);
  }
  return loadAllLessonProgress();
}

function flattenCourseLessons(course: PublicCatalogCourse): CourseLessonRef[] {
  const result: CourseLessonRef[] = [];
  for (const [moduleIndex, mod] of course.modules.entries()) {
    for (const lesson of mod.lessons) {
      result.push({
        courseId: course.id,
        moduleId: mod.id,
        moduleTitle: mod.title,
        moduleLevel: mod.level,
        moduleIndex,
        lessonIndexInCourse: result.length,
        lesson,
        href: `/cursos/${course.id}/licoes/${lesson.id}`,
      });
    }
  }
  return result;
}

function isLessonCompleted(
  lesson: PublicCatalogLesson,
  progress: LessonProgressSummary | undefined,
): boolean {
  if (!progress || lesson.exerciseCount <= 0) {
    return false;
  }
  return progress.completedExerciseIds.length >= lesson.exerciseCount;
}

function isLessonInProgress(
  lesson: PublicCatalogLesson,
  progress: LessonProgressSummary | undefined,
): boolean {
  if (!progress || isLessonCompleted(lesson, progress)) {
    return false;
  }
  return progress.completedExerciseIds.length > 0 || progress.lastExerciseIndex > 0;
}

export function formatLessonStatusLabel(
  lesson: PublicCatalogLesson,
  progress: LessonProgressSummary | undefined,
): string {
  const completedCount = progress?.completedExerciseIds.length ?? 0;
  if (lesson.exerciseCount > 0 && completedCount >= lesson.exerciseCount) {
    return `Concluída (${String(lesson.exerciseCount)}/${String(lesson.exerciseCount)})`;
  }
  if (completedCount > 0) {
    return `Continuar (${String(completedCount)}/${String(lesson.exerciseCount)})`;
  }
  return "Iniciar lição";
}

export function getModuleProgressStats(
  courseId: string,
  mod: PublicCatalogModule,
  progressMap: Record<string, LessonProgressSummary>,
): { completedLessons: number; totalLessons: number } {
  let completedLessons = 0;
  for (const lesson of mod.lessons) {
    if (isLessonCompleted(lesson, progressMap[lessonProgressKey(courseId, lesson.id)])) {
      completedLessons += 1;
    }
  }
  return {
    completedLessons,
    totalLessons: mod.lessons.length,
  };
}

export function getCourseProgressStats(
  course: PublicCatalogCourse,
  progressMap: Record<string, LessonProgressSummary>,
): {
  completedLessons: number;
  totalLessons: number;
  completedModules: number;
  totalModules: number;
} {
  let completedLessons = 0;
  let totalLessons = 0;
  let completedModules = 0;

  for (const mod of course.modules) {
    const stats = getModuleProgressStats(course.id, mod, progressMap);
    completedLessons += stats.completedLessons;
    totalLessons += stats.totalLessons;
    if (stats.totalLessons > 0 && stats.completedLessons === stats.totalLessons) {
      completedModules += 1;
    }
  }

  return {
    completedLessons,
    totalLessons,
    completedModules,
    totalModules: course.modules.length,
  };
}

export function findResumeLesson(
  course: PublicCatalogCourse,
  progressMap: Record<string, LessonProgressSummary>,
): ResumeTarget | undefined {
  const flat = flattenCourseLessons(course);
  if (flat.length === 0) {
    return undefined;
  }

  let latestInProgress: { ref: CourseLessonRef; updatedAt: string } | undefined;
  for (const ref of flat) {
    const record = progressMap[lessonProgressKey(course.id, ref.lesson.id)];
    if (record && isLessonInProgress(ref.lesson, record)) {
      if (!latestInProgress || record.updatedAt > latestInProgress.updatedAt) {
        latestInProgress = { ref, updatedAt: record.updatedAt };
      }
    }
  }

  if (latestInProgress) {
    return { ref: latestInProgress.ref, reason: "in-progress" };
  }

  let anyCompleted = false;
  for (const ref of flat) {
    const record = progressMap[lessonProgressKey(course.id, ref.lesson.id)];
    if (isLessonCompleted(ref.lesson, record)) {
      anyCompleted = true;
      continue;
    }
    return {
      ref,
      reason: anyCompleted ? "next-incomplete" : "start",
    };
  }

  const last = flat.at(-1);
  return last ? { ref: last, reason: "completed" } : undefined;
}

export function getAdjacentLessons(
  course: PublicCatalogCourse,
  lessonId: string,
): {
  current?: CourseLessonRef;
  previous?: AdjacentLessonRef;
  next?: AdjacentLessonRef;
} {
  const flat = flattenCourseLessons(course);
  const index = flat.findIndex((item) => item.lesson.id === lessonId);
  if (index === -1) {
    return {};
  }
  const current = flat[index];
  if (!current) {
    return {};
  }
  const prevRef = index > 0 ? flat[index - 1] : undefined;
  const nextRef = index + 1 < flat.length ? flat[index + 1] : undefined;

  return {
    current,
    ...(prevRef
      ? {
          previous: {
            ref: prevRef,
            crossesModule: prevRef.moduleId !== current.moduleId,
          },
        }
      : {}),
    ...(nextRef
      ? {
          next: {
            ref: nextRef,
            crossesModule: nextRef.moduleId !== current.moduleId,
          },
        }
      : {}),
  };
}

export function getUnmetPrerequisites(
  course: PublicCatalogCourse,
  lessonId: string,
  progressMap: Record<string, LessonProgressSummary>,
): UnmetPrerequisite[] {
  const flat = flattenCourseLessons(course);
  const byId = new Map(flat.map((item) => [item.lesson.id, item]));
  const current = byId.get(lessonId);
  if (!current || current.lesson.requires.length === 0) {
    return [];
  }

  const unmet: UnmetPrerequisite[] = [];
  for (const reqId of current.lesson.requires) {
    const target = byId.get(reqId);
    if (!target) {
      continue;
    }
    const progress = progressMap[lessonProgressKey(course.id, target.lesson.id)];
    if (!isLessonCompleted(target.lesson, progress)) {
      unmet.push({
        id: target.lesson.id,
        title: target.lesson.title,
        moduleTitle: target.moduleTitle,
        href: target.href,
      });
    }
  }
  return unmet;
}

export function formatLevelLabel(level: string): string {
  switch (level) {
    case "iniciante":
      return "Iniciante";
    case "iniciante-avancando":
      return "Iniciante avançando";
    case "intermediario-inicial":
      return "Intermediário inicial";
    default:
      return level;
  }
}
