import { createSignal } from "solid-js";
import type { LessonProgressSummary } from "./courseNavigation";

export const XP_PER_EXERCISE = 5;
export const XP_PER_LEVEL = 100;
export const DAILY_XP_GOAL = 20;
export const HEARTS_PER_LESSON = 5;

export interface LearnerStatsSummary {
  xp: number;
  dailyXp: number;
  dailyGoal: number;
  streak: number;
  level: number;
  xpInLevel: number;
  completedLessonsToday: number;
}

export type ThemeTone = "primary" | "success" | "warning" | "info" | "secondary";

const MODULE_TONES: readonly ThemeTone[] = ["primary", "success", "warning", "info", "secondary"];

const COURSE_TONES: Record<string, ThemeTone> = {
  sql: "primary",
  javascript: "warning",
  html: "secondary",
  css: "info",
  python: "success",
};

const DAILY_TIPS: ReadonlyArray<{ text: string; courseId: string }> = [
  {
    text: "Em SQL, sempre teste o filtro com SELECT antes de rodar UPDATE ou DELETE.",
    courseId: "sql",
  },
  {
    text: "Em JavaScript, prefira const por padrão e use let só quando o valor precisar mudar.",
    courseId: "javascript",
  },
  {
    text: "Use tags semânticas como header, main, nav e button para facilitar a navegação por teclado.",
    courseId: "html",
  },
  {
    text: "Em CSS, prefira unidades relativas como rem e layouts com Flexbox e Grid para telas pequenas.",
    courseId: "css",
  },
  {
    text: "Em Python, nomes claros e funções curtas deixam cada teste muito mais fácil de ler e depurar.",
    courseId: "python",
  },
];

const [statsVersion, setStatsVersion] = createSignal(0);
const [verifiedXpBonus, setVerifiedXpBonusSignal] = createSignal(0);

export function getLearnerStatsVersion(): number {
  return statsVersion();
}

export function getVerifiedXpBonus(): number {
  return verifiedXpBonus();
}

export function setVerifiedXpBonus(total: number): void {
  setVerifiedXpBonusSignal(total);
}

export function notifyLearnerStatsChanged(): void {
  setStatsVersion((v) => v + 1);
}

export function getModuleThemeTone(index: number): ThemeTone {
  return MODULE_TONES[index % MODULE_TONES.length] ?? "primary";
}

export function getCourseThemeTone(courseId: string, fallbackIndex = 0): ThemeTone {
  return COURSE_TONES[courseId] ?? getModuleThemeTone(fallbackIndex);
}

export function getTipOfTheDay(): { text: string; courseId: string } {
  const day = Math.floor(Date.now() / 86_400_000);
  return DAILY_TIPS[day % DAILY_TIPS.length] ?? DAILY_TIPS[0]!;
}

function isoDayKey(isoDate: string): string {
  return isoDate.slice(0, 10);
}

function computeStreakFromDays(activeDays: Set<string>, todayKey: string): number {
  if (activeDays.size === 0) {
    return 0;
  }
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`);
  if (Number.isNaN(todayMs)) {
    return 0;
  }
  const yesterdayKey = new Date(todayMs - 86_400_000).toISOString().slice(0, 10);
  let cursorMs = activeDays.has(todayKey)
    ? todayMs
    : activeDays.has(yesterdayKey)
      ? todayMs - 86_400_000
      : Number.NaN;

  if (Number.isNaN(cursorMs)) {
    return 0;
  }

  let streak = 0;
  while (activeDays.has(new Date(cursorMs).toISOString().slice(0, 10))) {
    streak += 1;
    cursorMs -= 86_400_000;
  }
  return streak;
}

export function deriveLearnerStats(
  progressMap: Record<string, LessonProgressSummary>,
  verifiedXp = 0,
): LearnerStatsSummary {
  const todayKey = new Date().toISOString().slice(0, 10);
  const activeDays = new Set<string>();
  let totalExercisesDone = 0;
  let dailyXp = 0;
  let completedLessonsToday = 0;

  for (const record of Object.values(progressMap)) {
    const done = record.completedExerciseIds.length;
    if (done <= 0) {
      continue;
    }
    totalExercisesDone += done;
    const day = isoDayKey(record.updatedAt);
    activeDays.add(day);
    if (day === todayKey) {
      dailyXp += done * XP_PER_EXERCISE;
      if (record.completedAt && isoDayKey(record.completedAt) === todayKey) {
        completedLessonsToday += 1;
      }
    }
  }

  const xp = totalExercisesDone * XP_PER_EXERCISE + verifiedXp;
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const xpInLevel = xp % XP_PER_LEVEL;

  return {
    xp,
    dailyXp,
    dailyGoal: DAILY_XP_GOAL,
    streak: computeStreakFromDays(activeDays, todayKey),
    level,
    xpInLevel,
    completedLessonsToday,
  };
}
