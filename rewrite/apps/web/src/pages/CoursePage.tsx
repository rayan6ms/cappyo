import type { PublicCatalogCourse } from "@cappyo/content-build/types";
import { useParams } from "@solidjs/router";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { getAuthState } from "../auth/sessionStore";
import { fetchCatalog } from "../lib/contentClient";
import {
  findResumeLesson,
  formatLessonStatusLabel,
  formatLevelLabel,
  getCourseProgressStats,
  getModuleProgressStats,
  getUnmetPrerequisites,
  lessonProgressKey,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";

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

  function resumeButtonLabel(): string {
    const target = resumeTarget();
    if (!target) {
      return "Iniciar trilha";
    }
    if (target.reason === "start") {
      return "Iniciar trilha";
    }
    if (target.reason === "completed") {
      return "Revisar última lição";
    }
    return "Retomar trilha";
  }

  return (
    <div class="space-y-8 min-w-0">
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
        <div role="status" class="min-h-dvh">
          <p class="text-sm text-(--ink-muted)">Carregando trilha do curso…</p>
        </div>
      </Show>

      <Show when={loadError()}>
        {(message) => (
          <section
            role="alert"
            class="rounded-xl border border-(--status-error-border) bg-(--status-error-bg) p-4 text-(--status-error-ink)"
          >
            <h1 id="conteudo-principal" tabindex="-1" class="text-xl font-bold">
              Não foi possível abrir o curso
            </h1>
            <p class="mt-2 text-sm">{message()}</p>
          </section>
        )}
      </Show>

      <Show when={course()}>
        {(loadedCourse) => (
          <>
            <header class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6">
              <div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span class="rounded-full border border-(--border-subtle) bg-(--surface-subtle) px-3 py-1 text-(--brand-accent) uppercase">
                  {loadedCourse().language}
                </span>
                <span class="rounded-full bg-(--surface-subtle) px-3 py-1 text-(--ink-muted)">
                  {loadedCourse().modules.length}{" "}
                  {loadedCourse().modules.length === 1 ? "módulo" : "módulos"}
                </span>
                <Show when={stats()}>
                  {(courseStats) => (
                    <span class="rounded-full bg-(--surface-subtle) px-3 py-1 text-(--ink-muted)">
                      {courseStats().totalLessons}{" "}
                      {courseStats().totalLessons === 1 ? "lição" : "lições"}
                    </span>
                  )}
                </Show>
              </div>

              <h1 id="conteudo-principal" tabindex="-1" class="page-title">
                {loadedCourse().title}
              </h1>
              <p class="text-(--ink-muted)">{loadedCourse().description}</p>

              <Show when={stats()}>
                {(courseStats) => (
                  <div class="flex flex-wrap items-center gap-3">
                    <progress
                      class="h-2.5 w-52 max-w-full overflow-hidden rounded-full"
                      value={courseStats().completedLessons}
                      max={courseStats().totalLessons}
                      aria-label="Progresso no curso"
                    />
                    <span
                      class="text-sm font-medium text-(--ink-muted)"
                      data-testid="course-progress-summary"
                    >
                      {courseStats().completedLessons} de {courseStats().totalLessons}{" "}
                      {courseStats().totalLessons === 1 ? "lição concluída" : "lições concluídas"}
                    </span>
                  </div>
                )}
              </Show>

              <Show when={resumeTarget()}>
                {(target) => (
                  <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4">
                    <div class="space-y-1 min-w-0">
                      <p class="text-xs font-semibold tracking-wide text-(--brand-accent) uppercase">
                        Módulo {target().ref.moduleIndex + 1} · {target().ref.moduleTitle}
                      </p>
                      <p class="font-semibold text-(--ink-primary)">
                        {target().ref.lesson.position}. {target().ref.lesson.title}
                      </p>
                      <p class="text-sm text-(--ink-muted)">{target().ref.lesson.objective}</p>
                    </div>
                    <a
                      href={target().ref.href}
                      data-testid="course-resume-link"
                      class="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
                    >
                      {resumeButtonLabel()}
                    </a>
                  </div>
                )}
              </Show>
            </header>

            <div class="space-y-6">
              <For each={loadedCourse().modules}>
                {(mod, moduleIndex) => {
                  const modStats = () =>
                    getModuleProgressStats(loadedCourse().id, mod, progressMap());
                  return (
                    <section
                      aria-labelledby={`module-heading-${mod.id}`}
                      data-testid={`module-section-${mod.id}`}
                      class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6"
                    >
                      <header class="flex flex-wrap items-start justify-between gap-3">
                        <div class="space-y-1 min-w-0">
                          <p class="text-xs font-semibold tracking-wide text-(--brand-accent) uppercase">
                            Módulo {moduleIndex() + 1} · {formatLevelLabel(mod.level)}
                          </p>
                          <h2 id={`module-heading-${mod.id}`} class="text-lg font-bold">
                            {mod.title}
                          </h2>
                          <p class="text-sm text-(--ink-muted)">{mod.description}</p>
                        </div>
                        <span class="rounded-full border border-(--border-subtle) bg-(--surface-subtle) px-3 py-1 text-xs font-semibold text-(--ink-muted)">
                          {modStats().completedLessons}/{modStats().totalLessons}{" "}
                          {modStats().totalLessons === 1 ? "lição" : "lições"}
                        </span>
                      </header>

                      <ol class="space-y-2.5">
                        <For each={mod.lessons}>
                          {(lesson) => {
                            const progress = () =>
                              progressMap()[lessonProgressKey(loadedCourse().id, lesson.id)];
                            const statusLabel = () => formatLessonStatusLabel(lesson, progress());
                            const unmet = () =>
                              getUnmetPrerequisites(loadedCourse(), lesson.id, progressMap());
                            return (
                              <li class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4">
                                <div class="space-y-1.5 min-w-0">
                                  <div class="flex flex-wrap items-center gap-2">
                                    <p class="font-semibold text-(--ink-primary)">
                                      {lesson.position}. {lesson.title}
                                    </p>
                                    <Show when={lesson.kind === "challenge"}>
                                      <span class="rounded-full border border-(--brand-accent)/40 bg-(--surface-card) px-2.5 py-0.5 text-xs font-semibold text-(--brand-accent)">
                                        Desafio
                                      </span>
                                    </Show>
                                  </div>
                                  <p class="text-sm text-(--ink-muted)">{lesson.objective}</p>
                                  <Show when={unmet().length > 0}>
                                    <p class="text-xs font-medium text-(--status-warn-ink)">
                                      Recomendado concluir antes:{" "}
                                      {unmet()
                                        .map((item) => item.title)
                                        .join(", ")}
                                    </p>
                                  </Show>
                                </div>

                                <a
                                  href={`/cursos/${loadedCourse().id}/licoes/${lesson.id}`}
                                  aria-label={`${statusLabel()} — ${lesson.title}`}
                                  class="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
                                >
                                  {statusLabel()}
                                </a>
                              </li>
                            );
                          }}
                        </For>
                      </ol>
                    </section>
                  );
                }}
              </For>
            </div>
          </>
        )}
      </Show>
    </div>
  );
}
