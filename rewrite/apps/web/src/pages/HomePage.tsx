import type { PublicCatalog, PublicCatalogCourse } from "@cappyo/content-build/types";
import { createEffect, createSignal, For, Show } from "solid-js";
import { getAuthState } from "../auth/sessionStore";
import { FoundationDisclosure } from "../components/FoundationDisclosure";
import { fetchCatalog } from "../lib/contentClient";
import {
  findResumeLesson,
  formatLessonStatusLabel,
  getCourseProgressStats,
  lessonProgressKey,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";

export function HomePage() {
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

  function resumeActionLabel(course: PublicCatalogCourse): string {
    const target = findResumeLesson(course, progressMap());
    if (!target) {
      return "Iniciar lição";
    }
    const progress = progressMap()[lessonProgressKey(course.id, target.ref.lesson.id)];
    if (target.reason === "completed") {
      return formatLessonStatusLabel(target.ref.lesson, progress);
    }
    if (target.reason === "next-incomplete") {
      return "Continuar trilha";
    }
    return formatLessonStatusLabel(target.ref.lesson, progress);
  }

  return (
    <div class="space-y-8">
      <section class="space-y-4">
        <p class="text-sm font-semibold tracking-wide text-(--brand-accent) uppercase">
          Prática no navegador
        </p>
        <h1 id="conteudo-principal" tabindex="-1" class="page-title">
          Aprenda programação em lições curtas com feedback imediato
        </h1>
        <p class="text-(--ink-muted)">
          Escolha uma trilha abaixo para praticar direto no navegador como visitante, com rascunhos
          e progresso salvos localmente mesmo quando os serviços de conta estiverem indisponíveis.
        </p>
      </section>

      <section aria-labelledby="trilhas-heading" class="space-y-4">
        <h2 id="trilhas-heading" class="text-xl font-semibold">
          Cursos disponíveis
        </h2>

        <Show when={catalogError()}>
          {(message) => (
            <p
              role="alert"
              class="rounded-xl border border-(--status-error-border) bg-(--status-error-bg) p-4 text-sm text-(--status-error-ink)"
            >
              {message()}
            </p>
          )}
        </Show>

        <Show
          when={catalog()}
          fallback={
            <div role="status" class="min-h-dvh space-y-5">
              <p class="text-sm text-(--ink-muted)">Carregando catálogo…</p>
            </div>
          }
        >
          {(loadedCatalog) => (
            <div class="space-y-5">
              <For each={loadedCatalog().courses}>
                {(course) => {
                  const stats = () => getCourseProgressStats(course, progressMap());
                  const resume = () => findResumeLesson(course, progressMap());
                  return (
                    <article
                      data-testid={`course-card-${course.id}`}
                      class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6"
                    >
                      <header class="space-y-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <p class="text-xs font-semibold tracking-wide text-(--brand-accent) uppercase">
                            {course.language} ·{" "}
                            {course.mode === "practice" ? "Prática gratuita" : "Verificada"}
                          </p>
                          <span class="text-xs font-semibold text-(--ink-muted)">
                            {stats().totalModules}{" "}
                            {stats().totalModules === 1 ? "módulo" : "módulos"} ·{" "}
                            {stats().totalLessons} {stats().totalLessons === 1 ? "lição" : "lições"}
                          </span>
                        </div>
                        <h3 class="text-lg font-bold">{course.title}</h3>
                        <p class="text-sm text-(--ink-muted)">{course.description}</p>
                        <div class="flex flex-wrap items-center gap-3 pt-1">
                          <progress
                            class="h-2 w-40 max-w-full overflow-hidden rounded-full"
                            value={stats().completedLessons}
                            max={stats().totalLessons}
                            aria-label={`Progresso em ${course.title}`}
                          />
                          <span class="text-xs font-medium text-(--ink-muted)">
                            {stats().completedLessons} de {stats().totalLessons}{" "}
                            {stats().totalLessons === 1 ? "lição concluída" : "lições concluídas"}
                          </span>
                        </div>
                      </header>

                      <Show when={resume()}>
                        {(target) => (
                          <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4">
                            <div class="space-y-1 min-w-0">
                              <p class="text-xs font-semibold text-(--brand-accent)">
                                Módulo {target().ref.moduleIndex + 1} · {target().ref.moduleTitle}
                              </p>
                              <p class="font-semibold text-(--ink-primary)">
                                {target().ref.lesson.position}. {target().ref.lesson.title}
                              </p>
                              <p class="text-sm text-(--ink-muted)">
                                {target().ref.lesson.objective}
                              </p>
                            </div>

                            <div class="flex flex-wrap items-center gap-2">
                              <a
                                href={target().ref.href}
                                class="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
                              >
                                {resumeActionLabel(course)}
                              </a>
                              <a
                                href={`/cursos/${course.id}`}
                                class="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-(--border-subtle) bg-(--surface-card) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) no-underline hover:bg-(--surface-canvas)"
                              >
                                Ver trilha ({stats().totalLessons}{" "}
                                {stats().totalLessons === 1 ? "lição" : "lições"})
                              </a>
                            </div>
                          </div>
                        )}
                      </Show>
                    </article>
                  );
                }}
              </For>
            </div>
          )}
        </Show>
      </section>

      <section aria-labelledby="visitante-heading" class="space-y-3">
        <h2 id="visitante-heading" class="text-xl font-semibold">
          Prática sem barreiras
        </h2>
        <FoundationDisclosure />
      </section>
    </div>
  );
}
