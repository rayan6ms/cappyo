import type { PublicCatalog } from "@cappyo/content-build/types";
import { createEffect, createSignal, For, Show } from "solid-js";
import { FoundationDisclosure } from "../components/FoundationDisclosure";
import { fetchCatalog } from "../lib/contentClient";
import { loadAllLessonProgress, type GuestLessonProgressRecord } from "../storage/guestStore";

export function HomePage() {
  const [catalog, setCatalog] = createSignal<PublicCatalog | undefined>();
  const [progressMap, setProgressMap] = createSignal<Record<string, GuestLessonProgressRecord>>({});
  const [catalogError, setCatalogError] = createSignal<string | undefined>();

  createEffect(
    () => true,
    () => {
      let cancelled = false;
      void Promise.all([fetchCatalog(), loadAllLessonProgress()])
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

  function lessonStatusLabel(courseId: string, lessonId: string, totalExercises: number): string {
    const record = progressMap()[`${courseId}:${lessonId}`];
    if (!record || record.completedExerciseIds.length === 0) {
      return "Iniciar lição";
    }
    if (record.completedExerciseIds.length >= totalExercises) {
      return `Concluída (${String(totalExercises)}/${String(totalExercises)})`;
    }
    return `Continuar (${String(record.completedExerciseIds.length)}/${String(totalExercises)})`;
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
                {(course) => (
                  <article class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6">
                    <header class="space-y-1">
                      <p class="text-xs font-semibold tracking-wide text-(--brand-accent) uppercase">
                        {course.language} ·{" "}
                        {course.mode === "practice" ? "Prática gratuita" : "Verificada"}
                      </p>
                      <h3 class="text-lg font-bold">{course.title}</h3>
                      <p class="text-sm text-(--ink-muted)">{course.description}</p>
                    </header>

                    <For each={course.modules}>
                      {(mod) => (
                        <div class="space-y-3 border-t border-(--border-subtle) pt-4">
                          <div>
                            <h4 class="text-base font-semibold">{mod.title}</h4>
                            <p class="text-sm text-(--ink-muted)">{mod.description}</p>
                          </div>

                          <ul class="space-y-2.5">
                            <For each={mod.lessons}>
                              {(lesson) => (
                                <li class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4">
                                  <div class="space-y-1 min-w-0">
                                    <p class="font-semibold text-(--ink-primary)">
                                      {lesson.position}. {lesson.title}
                                    </p>
                                    <p class="text-sm text-(--ink-muted)">{lesson.objective}</p>
                                  </div>

                                  <a
                                    href={`/cursos/${course.id}/licoes/${lesson.id}`}
                                    class="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
                                  >
                                    {lessonStatusLabel(course.id, lesson.id, lesson.exerciseCount)}
                                  </a>
                                </li>
                              )}
                            </For>
                          </ul>
                        </div>
                      )}
                    </For>
                  </article>
                )}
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
