import type { PublicCatalogCourse } from "@cappyo/content-build/types";
import { useParams } from "@solidjs/router";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { getAuthState } from "../auth/sessionStore";
import { Cappy } from "../components/Cappy";
import { JourneyRail } from "../components/JourneyRail";
import { ModuleJourneySection } from "../components/ModuleJourneySection";
import { fetchCatalog } from "../lib/contentClient";
import {
  findResumeLesson,
  getCourseProgressStats,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import { deriveLearnerStats, getVerifiedXpBonus } from "../lib/learnerStats";

export default function CoursePage() {
  const params = useParams();
  const [course, setCourse] = createSignal<PublicCatalogCourse | undefined>();
  const [progressMap, setProgressMap] = createSignal<Record<string, LessonProgressSummary>>({});
  const [loadError, setLoadError] = createSignal<string | undefined>();
  const [loading, setLoading] = createSignal(true);

  createEffect(
    () => {
      const auth = getAuthState();
      return {
        accountId: auth.status === "authenticated" ? auth.user?.userId : undefined,
        courseId: params.courseId ?? "",
      };
    },
    ({ accountId, courseId }) => {
      if (!courseId) {
        return undefined;
      }

      let cancelled = false;
      setLoading(true);
      setLoadError(undefined);

      void Promise.all([fetchCatalog(), loadActiveActorProgressMap(accountId)])
        .then(([catalog, loadedProgress]) => {
          if (cancelled) {
            return;
          }
          const found = catalog.courses.find((item) => item.id === courseId);
          if (!found) {
            setCourse(undefined);
            setLoadError(`Curso "${courseId}" não encontrado.`);
            setLoading(false);
            return;
          }
          setCourse(found);
          setProgressMap(loadedProgress);
          document.title = `${found.title} | Cappyo`;
          setLoading(false);
        })
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }
          setLoadError(
            error instanceof Error ? error.message : "Não foi possível carregar este curso.",
          );
          setLoading(false);
        });

      return () => {
        cancelled = true;
      };
    },
  );

  const stats = createMemo(() => {
    const current = course();
    return current ? getCourseProgressStats(current, progressMap()) : undefined;
  });

  const resumeTarget = createMemo(() => {
    const current = course();
    return current ? findResumeLesson(current, progressMap()) : undefined;
  });

  const learnerStats = createMemo(() => deriveLearnerStats(progressMap(), getVerifiedXpBonus()));

  function resumeButtonLabel(): string {
    const target = resumeTarget();
    if (!target || target.reason === "start") {
      return "Começar";
    }
    if (target.reason === "completed") {
      return "Revisar última lição";
    }
    return "Continuar";
  }

  function firstLessonIndexFor(moduleIndex: number): number {
    const current = course();
    if (!current) {
      return 0;
    }
    let total = 0;
    for (let i = 0; i < moduleIndex; i++) {
      total += current.modules[i]?.lessons.length ?? 0;
    }
    return total;
  }

  return (
    <div class="cappy-journey-layout">
      <div class="flex min-w-0 flex-col gap-8">
        <nav aria-label="Trilha de navegação" class="breadcrumb text-sm">
          <ol>
            <li>
              <a href="/">Cursos</a>
            </li>
            <Show when={course()}>
              {(loaded) => (
                <li>
                  <a href={`/cursos/${loaded().id}`} aria-current="page">
                    {loaded().title}
                  </a>
                </li>
              )}
            </Show>
          </ol>
        </nav>

        <Show when={loading()}>
          <div role="status" class="cappy-card text-center">
            <p class="text-sm font-bold text-(--ink-muted)">Carregando trilha do curso…</p>
          </div>
        </Show>

        <Show when={loadError()}>
          {(message) => (
            <section
              role="alert"
              class="rounded-2xl border-2 border-(--status-error-border) bg-(--status-error-bg) p-5 text-(--status-error-ink)"
            >
              <h1 id="conteudo-principal" tabindex="-1" class="text-xl font-black">
                Não foi possível abrir o curso
              </h1>
              <p class="mt-2 text-sm font-semibold">{message()}</p>
            </section>
          )}
        </Show>

        <Show when={course()}>
          {(loadedCourse) => (
            <>
              <section class="cappy-hero-wrap" aria-label="Continue de onde parou">
                <div class="cappy-hero-cappy">
                  <Cappy humor="espiando" tamanho={110} borda={false} priority />
                </div>

                <div class="cappy-hero-card cappy-hero-card-split">
                  <div class="min-w-0">
                    <p class="m-0 text-sm font-extrabold text-(--cappy-violet-hover)">
                      {resumeTarget()?.reason === "completed"
                        ? "Trilha concluída!"
                        : (stats()?.completedLessons ?? 0) === 0
                          ? "Comece por aqui"
                          : "Continue de onde parou"}
                    </p>
                    <h1
                      id="conteudo-principal"
                      tabindex="-1"
                      class="mt-0.5 text-2xl font-black leading-tight text-(--cappy-violet-ink)"
                    >
                      {loadedCourse().title}
                    </h1>
                    <p class="mt-1 text-sm font-semibold text-(--cappy-violet-ink)/85">
                      {loadedCourse().description}
                    </p>
                  </div>

                  <Show when={resumeTarget()}>
                    {(target) => (
                      <a
                        href={target().ref.href}
                        data-testid="course-resume-link"
                        class="btn-3d btn-3d-violet shrink-0"
                      >
                        {resumeButtonLabel()}
                      </a>
                    )}
                  </Show>

                  <Show when={stats()}>
                    {(courseStats) => (
                      <div class="col-span-full space-y-1.5">
                        <div
                          class="h-2.5 overflow-hidden rounded-full bg-(--cappy-violet-border)"
                          role="progressbar"
                          aria-label="Lições concluídas na trilha"
                          aria-valuenow={courseStats().completedLessons}
                          aria-valuemin={0}
                          aria-valuemax={courseStats().totalLessons}
                        >
                          <span
                            class="block h-full rounded-full bg-(--cappy-violet) transition-[width] duration-300"
                            style={{
                              width: `${String((courseStats().completedLessons / Math.max(1, courseStats().totalLessons)) * 100)}%`,
                            }}
                          />
                        </div>
                        <p
                          class="m-0 text-xs font-extrabold text-(--cappy-violet-hover)"
                          data-testid="course-progress-summary"
                        >
                          {courseStats().completedLessons} de {courseStats().totalLessons}{" "}
                          {courseStats().totalLessons === 1
                            ? "lição concluída"
                            : "lições concluídas"}
                        </p>
                      </div>
                    )}
                  </Show>
                </div>
              </section>

              <div class="flex flex-col gap-10">
                <For each={loadedCourse().modules}>
                  {(mod, moduleIndex) => (
                    <ModuleJourneySection
                      courseId={loadedCourse().id}
                      module={mod}
                      moduleIndex={moduleIndex()}
                      firstLessonIndex={firstLessonIndexFor(moduleIndex())}
                      currentLessonId={resumeTarget()?.ref.lesson.id}
                      progressMap={progressMap()}
                    />
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
      </div>

      <JourneyRail stats={learnerStats()} />
    </div>
  );
}
