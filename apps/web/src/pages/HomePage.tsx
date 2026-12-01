import type { PublicCatalog, PublicCatalogCourse } from "@cappyo/content-build/types";
import { useNavigate } from "@solidjs/router";
import { createEffect, createMemo, createSignal, For, lazy, Loading, Show } from "solid-js";
import { getAuthState } from "../auth/authSignal";
import { CappyLoading } from "../components/CappyLoading";

const FoundationDisclosure = lazy(() =>
  import("../components/FoundationDisclosure").then((mod) => ({
    default: mod.FoundationDisclosure,
  })),
);
const JourneyRail = lazy(() =>
  import("../components/JourneyRail").then((mod) => ({
    default: mod.JourneyRail,
  })),
);
import { fetchCatalog } from "../lib/contentClient";
import {
  findResumeLesson,
  getCourseProgressStats,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import { deriveLearnerStats, getCourseThemeTone, getVerifiedXpBonus } from "../lib/learnerStats";

export function HomePage() {
  const navigate = useNavigate();
  const [catalog, setCatalog] = createSignal<PublicCatalog | undefined>();
  const [progressMap, setProgressMap] = createSignal<Record<string, LessonProgressSummary>>({});
  const [catalogError, setCatalogError] = createSignal<string | undefined>();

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
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }
          setCatalogError(
            error instanceof Error
              ? error.message
              : "Não foi possível carregar o catálogo de cursos.",
          );
        });
      return () => {
        cancelled = true;
      };
    },
  );

  const learnerStats = createMemo(() => deriveLearnerStats(progressMap(), getVerifiedXpBonus()));

  const overallProgress = createMemo(() => {
    const loaded = catalog();
    if (!loaded) {
      return { completed: 0, total: 0 };
    }
    let completed = 0;
    let total = 0;
    for (const course of loaded.courses) {
      const stats = getCourseProgressStats(course, progressMap());
      completed += stats.completedLessons;
      total += stats.totalLessons;
    }
    return { completed, total };
  });

  const primaryResume = createMemo(() => {
    const loaded = catalog();
    if (!loaded || loaded.courses.length === 0) {
      return undefined;
    }
    for (const course of loaded.courses) {
      const target = findResumeLesson(course, progressMap());
      if (target && target.reason === "in-progress") {
        return { course, target };
      }
    }
    const defaultCourse = loaded.courses.find((c) => c.id === "sql") ?? loaded.courses[0];
    if (!defaultCourse) {
      return undefined;
    }
    const target = findResumeLesson(defaultCourse, progressMap());
    return target ? { course: defaultCourse, target } : undefined;
  });

  function resumeActionLabel(course: PublicCatalogCourse): string {
    const target = findResumeLesson(course, progressMap());
    if (!target || target.reason === "start") {
      return "Começar";
    }
    if (target.reason === "completed") {
      return "Revisar";
    }
    return "Continuar";
  }

  return (
    <div class="cappy-journey-layout">
      <div class="flex min-w-0 flex-col gap-8">
        <section class="cappy-hero-wrap" aria-label="Boas-vindas e continuação">
          <div class="cappy-hero-cappy" aria-hidden="true">
            <div
              class="cappy-palco cappy-palco-espiando"
              style={{ width: "110px", height: "105px" }}
            >
              <div class="cappy-ator cappy-peek-actor" style={{ width: "86%" }}>
                <picture>
                  <source srcset="/cappy/cappy-espiando.webp" type="image/webp" />
                  <img
                    src="/cappy/cappy-espiando.png"
                    alt=""
                    width="240"
                    height="167"
                    draggable={false}
                    decoding="async"
                    loading="eager"
                  />
                </picture>
              </div>
            </div>
          </div>

          <div class="cappy-hero-card cappy-hero-card-split">
            <div class="min-w-0">
              <p class="m-0 text-sm font-extrabold text-(--cappy-violet-hover)">
                {overallProgress().completed === 0 ? "Comece por aqui" : "Continue de onde parou"}
              </p>
              <h1
                id="conteudo-principal"
                tabindex="-1"
                class="mt-1 text-[1.75rem] font-black leading-tight text-(--cappy-violet-ink) sm:text-3xl"
              >
                Aprenda programação jogando com o Cappyo
              </h1>
              <p class="mt-1.5 text-sm font-semibold text-(--cappy-violet-ink)/85">
                Lições curtas no navegador com feedback imediato — SQL, JavaScript, HTML, CSS e
                Python.
              </p>
            </div>

            <button
              type="button"
              disabled={!primaryResume()}
              onClick={() => {
                const target = primaryResume();
                if (target) {
                  navigate(target.target.ref.href);
                }
              }}
              class="btn-3d btn-3d-violet shrink-0"
            >
              {overallProgress().completed === 0 ? "Começar" : "Continuar"}
            </button>

            <div
              class="cappy-glossy-track col-span-full"
              role="progressbar"
              aria-label="Lições concluídas na plataforma"
              aria-valuenow={overallProgress().completed}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, overallProgress().total)}
              title={`${String(overallProgress().completed)} de ${String(overallProgress().total)} lições`}
            >
              <div
                class="cappy-glossy-fill"
                style={{
                  width: `${String((overallProgress().completed / Math.max(1, overallProgress().total)) * 100)}%`,
                  "--bar-color": "var(--cappy-violet)",
                }}
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="trilhas-heading" class="flex flex-col gap-5">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="trilhas-heading" class="text-xl font-black text-(--ink-primary)">
              Trilhas disponíveis
            </h2>
            <span class="text-sm font-bold text-(--ink-muted)">
              {overallProgress().completed} de {overallProgress().total} lições feitas
            </span>
          </div>

          <Show when={catalogError()}>
            {(message) => (
              <p
                role="alert"
                class="rounded-2xl border-2 border-(--status-error-border) bg-(--status-error-bg) p-4 text-sm font-bold text-(--status-error-ink)"
              >
                {message()}
              </p>
            )}
          </Show>

          <Show
            when={catalog()}
            fallback={<CappyLoading label="CARREGANDO TRILHAS..." fullHeight />}
          >
            {(loadedCatalog) => (
              <div class="flex flex-col gap-5">
                <For each={loadedCatalog().courses}>
                  {(course, index) => {
                    const tone = () => getCourseThemeTone(course.id, index());
                    const stats = () => getCourseProgressStats(course, progressMap());
                    const resume = () => findResumeLesson(course, progressMap());
                    const pct = () =>
                      stats().totalLessons > 0
                        ? Math.round((stats().completedLessons / stats().totalLessons) * 100)
                        : 0;

                    return (
                      <article
                        data-testid={`course-card-${course.id}`}
                        class={`overflow-hidden rounded-[18px] border-2 border-(--border-subtle) bg-(--surface-card) theme-${tone()}`}
                      >
                        <header
                          class="flex flex-wrap items-start justify-between gap-2 px-5 py-4 text-white"
                          style={{ background: "var(--face)" }}
                        >
                          <div class="min-w-0">
                            <p class="m-0 text-xs font-extrabold tracking-wide text-white uppercase">
                              {course.language} · {stats().totalModules}{" "}
                              {stats().totalModules === 1 ? "módulo" : "módulos"} ·{" "}
                              {stats().totalLessons}{" "}
                              {stats().totalLessons === 1 ? "lição" : "lições"}
                            </p>
                            <h3 class="mt-0.5 text-xl font-black leading-tight">{course.title}</h3>
                          </div>
                          <span class="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold text-white">
                            {stats().completedLessons}/{stats().totalLessons} feitas
                          </span>
                        </header>

                        <div class="space-y-4 p-5">
                          <p class="m-0 text-sm font-semibold leading-relaxed text-(--ink-muted)">
                            {course.description}
                          </p>

                          <div class="space-y-1.5">
                            <div
                              class="cappy-glossy-track"
                              role="progressbar"
                              aria-label={`Progresso em ${course.title}`}
                              aria-valuenow={stats().completedLessons}
                              aria-valuemin={0}
                              aria-valuemax={stats().totalLessons}
                            >
                              <div
                                class="cappy-glossy-fill"
                                style={{
                                  width: `${String(pct())}%`,
                                  "--bar-color": "var(--face)",
                                }}
                              />
                            </div>
                            <p class="m-0 text-xs font-bold text-(--ink-muted)">
                              {stats().completedLessons} de {stats().totalLessons}{" "}
                              {stats().totalLessons === 1 ? "lição concluída" : "lições concluídas"}
                            </p>
                          </div>

                          <Show when={resume()}>
                            {(target) => (
                              <div class="flex flex-col gap-3 border-t-2 border-(--border-subtle) pt-4 sm:flex-row sm:items-center sm:justify-between">
                                <div class="min-w-0 space-y-0.5">
                                  <p class="m-0 text-xs font-extrabold text-(--soft-ink)">
                                    Módulo {target().ref.moduleIndex + 1} ·{" "}
                                    {target().ref.moduleTitle}
                                  </p>
                                  <p class="m-0 text-sm font-extrabold text-(--ink-primary)">
                                    {target().ref.lesson.position}. {target().ref.lesson.title}
                                  </p>
                                </div>

                                <div class="flex flex-wrap items-center gap-2.5">
                                  <a
                                    href={target().ref.href}
                                    class="btn-3d btn-3d-theme shrink-0 px-4 text-xs"
                                  >
                                    {resumeActionLabel(course)}
                                  </a>
                                  <a
                                    href={`/cursos/${course.id}`}
                                    class="btn-3d btn-3d-outline shrink-0 px-4 text-xs"
                                  >
                                    Ver trilha
                                  </a>
                                </div>
                              </div>
                            )}
                          </Show>
                        </div>
                      </article>
                    );
                  }}
                </For>
              </div>
            )}
          </Show>
        </section>

        <section aria-labelledby="visitante-heading" class="space-y-3">
          <h2 id="visitante-heading" class="text-lg font-black text-(--ink-primary)">
            Prática sem barreiras
          </h2>
          <Loading
            fallback={
              <div class="min-h-14 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card)" />
            }
          >
            <FoundationDisclosure />
          </Loading>
        </section>
      </div>

      <Loading fallback={<aside class="cappy-journey-rail" aria-hidden="true" />}>
        <JourneyRail stats={learnerStats()} />
      </Loading>
    </div>
  );
}
