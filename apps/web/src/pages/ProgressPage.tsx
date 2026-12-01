import type { PublicCatalog } from "@cappyo/content-build/types";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { getAuthState } from "../auth/authSignal";
import { Cappy } from "../components/Cappy";
import { FlameIcon, GraduationCapIcon, ZapIcon } from "../components/Icons";
import { fetchCatalog } from "../lib/contentClient";
import {
  findResumeLesson,
  getCourseProgressStats,
  getModuleProgressStats,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import {
  deriveLearnerStats,
  getCourseThemeTone,
  getModuleThemeTone,
  getVerifiedXpBonus,
  XP_PER_LEVEL,
  type LearnerStatsSummary,
} from "../lib/learnerStats";

function motivationalMessage(stats: LearnerStatsSummary, goalReached: boolean): string {
  if (goalReached) {
    return "Meta de hoje batida! Mandou bem.";
  }
  if (stats.dailyXp > 0) {
    return `Faltam ${String(stats.dailyGoal - stats.dailyXp)} XP para a meta de hoje.`;
  }
  if (stats.streak > 0) {
    return "Faça uma lição hoje para não perder a sequência.";
  }
  return "Bora começar? Uma lição já conta para a meta de hoje.";
}

export default function ProgressPage() {
  const [catalog, setCatalog] = createSignal<PublicCatalog | undefined>();
  const [progressMap, setProgressMap] = createSignal<Record<string, LessonProgressSummary>>({});

  createEffect(
    () => {
      const auth = getAuthState();
      return auth.status === "authenticated" ? auth.user?.userId : undefined;
    },
    (accountId) => {
      let cancelled = false;
      void Promise.all([fetchCatalog(), loadActiveActorProgressMap(accountId)])
        .then(([loadedCatalog, loadedProgress]) => {
          if (cancelled) {
            return;
          }
          setCatalog(loadedCatalog);
          setProgressMap(loadedProgress);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    },
  );

  const stats = createMemo(() => deriveLearnerStats(progressMap(), getVerifiedXpBonus()));

  const totals = createMemo(() => {
    const loaded = catalog();
    if (!loaded) {
      return { completed: 0, total: 0 };
    }
    let completed = 0;
    let total = 0;
    for (const course of loaded.courses) {
      const cStats = getCourseProgressStats(course, progressMap());
      completed += cStats.completedLessons;
      total += cStats.totalLessons;
    }
    return { completed, total };
  });

  const nextLesson = createMemo(() => {
    const loaded = catalog();
    if (!loaded) {
      return undefined;
    }
    for (const course of loaded.courses) {
      const target = findResumeLesson(course, progressMap());
      if (target && target.reason !== "completed") {
        return target.ref;
      }
    }
    return undefined;
  });

  const goalReached = () => stats().dailyXp >= stats().dailyGoal;

  return (
    <div class="mx-auto flex w-full max-w-[660px] flex-col gap-6 px-4 py-8 sm:py-10">
      <h1 id="conteudo-principal" tabindex="-1" class="page-title">
        Meu progresso
      </h1>

      <section class="flex items-end gap-3" aria-live="polite">
        <Show
          when={goalReached()}
          fallback={
            <picture class="w-24 shrink-0 select-none sm:w-28">
              <source srcset="/cappy/cappy-joinha.webp" type="image/webp" />
              <img
                src="/cappy/cappy-joinha.png"
                alt=""
                width="110"
                height="110"
                draggable={false}
                decoding="async"
                class="block h-auto w-full"
              />
            </picture>
          }
        >
          <Cappy humor="acertou" tamanho={124} />
        </Show>

        <p class="cappy-balao mb-3 text-base font-extrabold leading-snug text-(--ink-primary)">
          {motivationalMessage(stats(), goalReached())}
        </p>
      </section>

      <ul class="m-0 grid list-none grid-cols-3 gap-3 p-0" aria-label="Estatísticas">
        <li class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) p-3.5 text-center sm:flex-row sm:gap-3 sm:text-start">
          <FlameIcon size={28} filled class="shrink-0 text-(--cappy-streak-icon)" />
          <div>
            <strong class="block text-xl font-black leading-none text-(--ink-primary)">
              {stats().streak}
            </strong>
            <span class="text-xs font-extrabold text-(--ink-muted)">
              {stats().streak === 1 ? "dia seguido" : "dias seguidos"}
            </span>
          </div>
        </li>

        <li class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) p-3.5 text-center sm:flex-row sm:gap-3 sm:text-start">
          <ZapIcon size={28} filled class="shrink-0 text-(--cappy-xp-icon)" />
          <div>
            <strong class="block text-xl font-black leading-none text-(--ink-primary)">
              {stats().xp}
            </strong>
            <span class="text-xs font-extrabold text-(--ink-muted)">XP no total</span>
          </div>
        </li>

        <li class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) p-3.5 text-center sm:flex-row sm:gap-3 sm:text-start">
          <GraduationCapIcon size={28} class="shrink-0 text-(--cappy-success)" />
          <div>
            <strong class="block text-xl font-black leading-none text-(--ink-primary)">
              {totals().completed}/{totals().total}
            </strong>
            <span class="text-xs font-extrabold text-(--ink-muted)">lições feitas</span>
          </div>
        </li>
      </ul>

      <section class="cappy-card flex flex-col gap-3">
        <div class="flex items-center gap-3.5">
          <span
            class="grid size-13 shrink-0 place-items-center rounded-full border-2 border-(--cappy-violet-edge) bg-(--cappy-violet) text-2xl font-black text-(--cappy-violet-cta-ink)"
            aria-hidden="true"
          >
            {stats().level}
          </span>
          <div>
            <h2 class="m-0 text-lg font-black text-(--ink-primary)">Nível {stats().level}</h2>
            <p class="m-0 text-sm font-bold text-(--ink-muted)">
              {XP_PER_LEVEL - stats().xpInLevel} XP para o nível {stats().level + 1}
            </p>
          </div>
        </div>
        <div
          class="cappy-glossy-track"
          role="progressbar"
          aria-label={`XP para o nível ${String(stats().level + 1)}`}
          aria-valuenow={stats().xpInLevel}
          aria-valuemin={0}
          aria-valuemax={XP_PER_LEVEL}
        >
          <div
            class="cappy-glossy-fill"
            style={{
              width: `${String(Math.min(100, (stats().xpInLevel / XP_PER_LEVEL) * 100))}%`,
              "--bar-color": "var(--cappy-violet)",
            }}
          />
        </div>
      </section>

      <section class="cappy-card flex flex-col gap-3">
        <h2 class="m-0 text-lg font-black text-(--ink-primary)">Meta de hoje</h2>
        <div
          class="cappy-glossy-track"
          role="progressbar"
          aria-label="Meta diária de XP"
          aria-valuenow={Math.min(stats().dailyXp, stats().dailyGoal)}
          aria-valuemin={0}
          aria-valuemax={stats().dailyGoal}
        >
          <div
            class="cappy-glossy-fill"
            style={{
              width: `${String(Math.min(100, (stats().dailyXp / stats().dailyGoal) * 100))}%`,
              "--bar-color": "var(--cappy-warning-bright)",
            }}
          />
        </div>
        <p class="m-0 text-sm font-bold text-(--ink-muted)">
          {Math.min(stats().dailyXp, stats().dailyGoal)} de {stats().dailyGoal} XP
        </p>
      </section>

      <Show when={catalog()}>
        {(loadedCatalog) => (
          <For each={loadedCatalog().courses}>
            {(course, courseIndex) => {
              const courseTone = () => getCourseThemeTone(course.id, courseIndex());
              const cStats = () => getCourseProgressStats(course, progressMap());
              return (
                <section class={`cappy-card flex flex-col gap-4 theme-${courseTone()}`}>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="m-0 text-lg font-black text-(--ink-primary)">{course.title}</h2>
                    <a
                      href={`/cursos/${course.id}`}
                      class="text-sm font-extrabold text-(--cappy-info-ink) hover:underline"
                    >
                      {cStats().completedLessons}/{cStats().totalLessons} lições →
                    </a>
                  </div>

                  <ul class="m-0 flex list-none flex-col gap-3.5 p-0">
                    <For each={course.modules}>
                      {(mod, modIndex) => {
                        const modTone = () => getModuleThemeTone(modIndex());
                        const mStats = () => getModuleProgressStats(course.id, mod, progressMap());
                        const pct = () =>
                          mStats().totalLessons > 0
                            ? (mStats().completedLessons / mStats().totalLessons) * 100
                            : 0;
                        return (
                          <li class={`theme-${modTone()}`}>
                            <div class="mb-1.5 flex justify-between gap-2 text-sm font-extrabold">
                              <span class="text-(--ink-primary)">{mod.title}</span>
                              <span class="text-(--ink-muted)">
                                {mStats().completedLessons} de {mStats().totalLessons}
                              </span>
                            </div>
                            <div
                              class="cappy-glossy-track"
                              role="progressbar"
                              aria-label={`Progresso em ${mod.title}`}
                              aria-valuenow={mStats().completedLessons}
                              aria-valuemin={0}
                              aria-valuemax={mStats().totalLessons}
                            >
                              <div
                                class="cappy-glossy-fill"
                                style={{
                                  width: `${String(pct())}%`,
                                  "--bar-color": "var(--face)",
                                }}
                              />
                            </div>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </section>
              );
            }}
          </For>
        )}
      </Show>

      <Show
        when={nextLesson()}
        fallback={
          <p class="text-center font-bold text-(--ink-muted)">
            Você concluiu todas as lições disponíveis. Parabéns!
          </p>
        }
      >
        {(target) => (
          <div class="space-y-2 text-center">
            <p class="m-0 text-xs font-extrabold text-(--ink-muted)">
              Próxima lição: {target().lesson.title}
            </p>
            <a href={target().href} class="btn-3d btn-3d-violet w-full text-center">
              Continuar
            </a>
          </div>
        )}
      </Show>
    </div>
  );
}
