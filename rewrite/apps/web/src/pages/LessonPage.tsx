import type {
  PublicCatalogCourse,
  PublicExercise,
  PublicLessonDocument,
} from "@cappyo/content-build/types";
import { useParams } from "@solidjs/router";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  lazy,
  Loading,
  Match,
  onCleanup,
  Show,
  Switch,
} from "solid-js";
import { recordSignedInCompletion } from "../auth/progressSync";
import { getAuthState, getInMemoryApiToken } from "../auth/sessionStore";
import { LessonHintDisclosure } from "../components/LessonHintDisclosure";
import { SqlResultTable } from "../components/SqlResultTable";
import { fetchCatalog, fetchFixtureText, fetchLessonByIds } from "../lib/contentClient";
import {
  getAdjacentLessons,
  getUnmetPrerequisites,
  lessonProgressKey,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import { evaluatePracticeExercise, type ExerciseFeedback } from "../lib/exerciseGrader";
import { createPracticeRunner } from "../runners/createPracticeRunner";
import type { CssPreviewPreferences, DomPlaygroundHost } from "../runners/domRunner";
import type { PracticeRunner } from "../runners/types";
import {
  loadAccountDrafts,
  loadAccountLessonProgress,
  saveAccountDraft,
} from "../storage/accountStore";
import {
  loadLessonDrafts,
  loadLessonProgress,
  saveExerciseDraft,
  saveLessonProgress,
} from "../storage/guestStore";

const CodeEditor = lazy(() => import("../components/CodeEditor"));
const HtmlPreviewFrame = lazy(() => import("../components/HtmlPreviewFrame"));

function exerciseTypeLabel(exercise: PublicExercise): string {
  if (exercise.gradingScope === "server-checkpoint") {
    return "Checkpoint verificado (opcional)";
  }
  switch (exercise.type) {
    case "multiple-choice":
      return "Múltipla escolha";
    case "text-completion":
      return "Lacuna de texto";
    case "code-completion":
      return "Lacuna de código";
    case "code-writing":
      return "Desafio de escrita";
    default:
      return "Atividade";
  }
}

function defaultDraftFor(exercise: PublicExercise): string {
  return exercise.type === "code-writing" ? exercise.initialCode : "";
}

function feedbackClasses(status: ExerciseFeedback["status"]): string {
  if (status === "correct") {
    return "border-(--status-success-border) bg-(--status-success-bg) text-(--status-success-ink)";
  }
  if (status === "timeout" || status === "aborted") {
    return "border-(--status-warn-border) bg-(--status-warn-bg) text-(--status-warn-ink)";
  }
  return "border-(--status-error-border) bg-(--status-error-bg) text-(--status-error-ink)";
}

function persistDraftForActiveActor(input: {
  courseId: string;
  lessonId: string;
  exerciseId: string;
  exerciseVersion: number;
  value: string;
}): Promise<void> {
  const auth = getAuthState();
  const accountId = auth.status === "authenticated" ? auth.user?.userId : undefined;
  if (accountId) {
    return saveAccountDraft(accountId, input);
  }
  return saveExerciseDraft(input);
}

export default function LessonPage() {
  const params = useParams();
  let runner: PracticeRunner | undefined;
  const fixtureCache = new Map<string, string>();
  let domIframe: HTMLIFrameElement | undefined;
  let domReady = false;
  let cssPreviewPreferences: CssPreviewPreferences = {
    colorScheme: "light",
    reducedMotion: "no-preference",
  };
  const domReadyWaiters = new Set<(ready: boolean) => void>();

  function setDomReadyState(nextReady: boolean): void {
    domReady = nextReady;
    if (nextReady) {
      for (const notify of domReadyWaiters) {
        notify(true);
      }
      domReadyWaiters.clear();
    }
  }

  const domHost: DomPlaygroundHost = {
    getIframe() {
      return domIframe;
    },
    isReady() {
      return domReady && domIframe !== undefined;
    },
    getCssPreviewPreferences() {
      return cssPreviewPreferences;
    },
    waitUntilReady(timeoutMs: number) {
      if (domReady && domIframe !== undefined) {
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          domReadyWaiters.delete(onReady);
          resolve(false);
        }, timeoutMs);
        function onReady(value: boolean): void {
          clearTimeout(timer);
          resolve(value);
        }
        domReadyWaiters.add(onReady);
      });
    },
  };

  const [lesson, setLesson] = createSignal<PublicLessonDocument | undefined>();
  const [course, setCourse] = createSignal<PublicCatalogCourse | undefined>();
  const [courseProgressMap, setCourseProgressMap] = createSignal<
    Record<string, LessonProgressSummary>
  >({});
  const [loadError, setLoadError] = createSignal<string | undefined>();
  const [loading, setLoading] = createSignal(true);

  const [activeIndex, setActiveIndex] = createSignal(0);
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const [completedIds, setCompletedIds] = createSignal<string[]>([]);
  const [feedbackByExercise, setFeedbackByExercise] = createSignal<
    Record<string, ExerciseFeedback>
  >({});
  const [running, setRunning] = createSignal(false);
  const [runPhase, setRunPhase] = createSignal<"idle" | "loading" | "running">("idle");
  const [draftStatus, setDraftStatus] = createSignal("Rascunhos salvos neste navegador");
  const checkpointSubmissionIds = new Map<string, string>();

  let feedbackRef: HTMLDivElement | undefined;
  let draftTimer: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => {
    if (draftTimer) {
      clearTimeout(draftTimer);
    }
    runner?.dispose();
    runner = undefined;
  });

  createEffect(
    () => {
      const auth = getAuthState();
      return {
        signedInAccountId: auth.status === "authenticated" ? auth.user?.userId : undefined,
        courseId: params.courseId ?? "",
        lessonId: params.lessonId ?? "",
      };
    },
    ({ signedInAccountId, courseId, lessonId }) => {
      if (!courseId || !lessonId) {
        return undefined;
      }

      let cancelled = false;
      runner?.dispose();
      runner = undefined;
      fixtureCache.clear();
      setLoading(true);
      setLoadError(undefined);
      setFeedbackByExercise({});

      void Promise.all([
        fetchLessonByIds(courseId, lessonId),
        fetchCatalog(),
        loadActiveActorProgressMap(signedInAccountId),
        signedInAccountId
          ? loadAccountDrafts(signedInAccountId, courseId, lessonId)
          : loadLessonDrafts(courseId, lessonId),
        signedInAccountId
          ? loadAccountLessonProgress(signedInAccountId, courseId, lessonId)
          : loadLessonProgress(courseId, lessonId),
      ])
        .then(([loadedLesson, loadedCatalog, loadedProgressMap, savedDrafts, savedProgress]) => {
          if (cancelled) {
            return;
          }
          runner = createPracticeRunner(loadedLesson.runner.id, {
            courseId: loadedLesson.courseId,
            domHost,
            onStatusChange: setRunPhase,
          });
          const initialDrafts: Record<string, string> = {};
          for (const ex of loadedLesson.exercises) {
            initialDrafts[ex.id] = savedDrafts[ex.id] ?? defaultDraftFor(ex);
          }
          setLesson(loadedLesson);
          setCourse(loadedCatalog.courses.find((item) => item.id === courseId));
          setCourseProgressMap(loadedProgressMap);
          setDrafts(initialDrafts);
          setCompletedIds(savedProgress?.completedExerciseIds ?? []);
          const safeIndex = Math.min(
            Math.max(0, savedProgress?.lastExerciseIndex ?? 0),
            Math.max(0, loadedLesson.exercises.length - 1),
          );
          setActiveIndex(safeIndex);
          document.title = `${loadedLesson.title} | Cappyo`;
          setLoading(false);
        })
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }
          setLoadError(
            error instanceof Error ? error.message : "Não foi possível carregar esta lição.",
          );
          setLoading(false);
        });

      return () => {
        cancelled = true;
      };
    },
  );

  const activeExercise = createMemo(() => {
    const currentLesson = lesson();
    if (!currentLesson) {
      return undefined;
    }
    return currentLesson.exercises[activeIndex()];
  });

  const activeDraft = createMemo(() => {
    const ex = activeExercise();
    if (!ex) {
      return "";
    }
    return drafts()[ex.id] ?? defaultDraftFor(ex);
  });

  const activeFeedback = createMemo(() => {
    const ex = activeExercise();
    if (!ex) {
      return undefined;
    }
    return feedbackByExercise()[ex.id];
  });

  const requiredPracticeExercises = createMemo(() => {
    const currentLesson = lesson();
    if (!currentLesson) {
      return [];
    }
    return currentLesson.exercises.filter((ex) => ex.gradingScope !== "server-checkpoint");
  });

  const completedPracticeCount = createMemo(() => {
    const done = completedIds();
    return requiredPracticeExercises().filter((ex) => done.includes(ex.id)).length;
  });

  const lessonCompleted = createMemo(() => {
    const required = requiredPracticeExercises();
    if (required.length === 0) {
      return false;
    }
    return required.every((ex) => completedIds().includes(ex.id));
  });

  const adjacentLessons = createMemo(() => {
    const currentCourse = course();
    const currentLesson = lesson();
    if (!currentCourse || !currentLesson) {
      return {};
    }
    return getAdjacentLessons(currentCourse, currentLesson.id);
  });

  const unmetPrerequisites = createMemo(() => {
    const currentCourse = course();
    const currentLesson = lesson();
    if (!currentCourse || !currentLesson) {
      return [];
    }
    return getUnmetPrerequisites(currentCourse, currentLesson.id, courseProgressMap());
  });

  function persistPosition(nextIndex: number, nextCompleted: string[]): void {
    const currentLesson = lesson();
    if (!currentLesson) {
      return;
    }
    const requiredIds = new Set(requiredPracticeExercises().map((ex) => ex.id));
    const completedPracticeIds = nextCompleted.filter((id) => requiredIds.has(id));
    const now = new Date().toISOString();
    setCourseProgressMap((prev) => ({
      ...prev,
      [lessonProgressKey(currentLesson.courseId, currentLesson.id)]: {
        completedExerciseIds: completedPracticeIds,
        lastExerciseIndex: nextIndex,
        ...(requiredIds.size > 0 && completedPracticeIds.length >= requiredIds.size
          ? { completedAt: now }
          : {}),
        updatedAt: now,
      },
    }));
    const auth = getAuthState();
    const accountId = auth.status === "authenticated" ? auth.user?.userId : undefined;
    if (accountId) {
      void recordSignedInCompletion({
        accountId,
        bearerToken: getInMemoryApiToken(),
        operation: {
          courseId: currentLesson.courseId,
          lessonId: currentLesson.id,
          lessonVersion: currentLesson.version,
          completedExerciseIds: completedPracticeIds,
          lastExerciseIndex: nextIndex,
          totalExercises: requiredIds.size,
        },
      });
      return;
    }
    void saveLessonProgress({
      courseId: currentLesson.courseId,
      lessonId: currentLesson.id,
      lessonVersion: currentLesson.version,
      completedExerciseIds: completedPracticeIds,
      lastExerciseIndex: nextIndex,
      totalExercises: requiredIds.size,
    });
  }

  function selectStep(nextIndex: number): void {
    if (running()) {
      runner?.stop();
      setRunning(false);
    }
    setActiveIndex(nextIndex);
    persistPosition(nextIndex, completedIds());
  }

  function updateDraft(exercise: PublicExercise, value: string): void {
    const currentLesson = lesson();
    setDrafts((prev) => ({ ...prev, [exercise.id]: value }));
    setDraftStatus("Salvando rascunho…");

    if (draftTimer) {
      clearTimeout(draftTimer);
    }
    if (!currentLesson) {
      return;
    }
    draftTimer = setTimeout(() => {
      void persistDraftForActiveActor({
        courseId: currentLesson.courseId,
        lessonId: currentLesson.id,
        exerciseId: exercise.id,
        exerciseVersion: exercise.version,
        value,
      }).then(() => {
        setDraftStatus("Rascunho salvo neste navegador");
      });
    }, 150);
  }

  function flushDraftNow(exercise: PublicExercise, value: string): void {
    const currentLesson = lesson();
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = undefined;
    }
    if (!currentLesson) {
      return;
    }
    void persistDraftForActiveActor({
      courseId: currentLesson.courseId,
      lessonId: currentLesson.id,
      exerciseId: exercise.id,
      exerciseVersion: exercise.version,
      value,
    }).then(() => {
      setDraftStatus("Rascunho salvo neste navegador");
    });
  }

  async function loadFixturesForExercise(
    currentLesson: PublicLessonDocument,
    exercise: PublicExercise,
  ): Promise<Record<string, string>> {
    const needed = [...currentLesson.fixtures, ...(exercise.fixtures ?? [])];
    if (needed.length === 0) {
      return {};
    }
    const entries = await Promise.all(
      needed.map(async (fixture) => {
        const cached = fixtureCache.get(fixture.id);
        if (cached !== undefined) {
          return [fixture.id, cached] as const;
        }
        const text = await fetchFixtureText(fixture.assetPath);
        fixtureCache.set(fixture.id, text);
        return [fixture.id, text] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  async function handleVerify(exercise: PublicExercise): Promise<void> {
    const currentLesson = lesson();
    if (!currentLesson || running()) {
      return;
    }
    const answer = drafts()[exercise.id] ?? defaultDraftFor(exercise);
    flushDraftNow(exercise, answer);

    if (exercise.gradingScope === "server-checkpoint") {
      if (!answer.trim()) {
        setFeedbackByExercise((prev) => ({
          ...prev,
          [exercise.id]: {
            status: "incorrect",
            headline: "Selecione uma resposta antes de enviar o checkpoint.",
            detail: "Escolha uma das alternativas para enviar para verificação no servidor.",
          },
        }));
        queueMicrotask(() => {
          feedbackRef?.focus();
        });
        return;
      }

      const token = getInMemoryApiToken();
      if (!token) {
        setFeedbackByExercise((prev) => ({
          ...prev,
          [exercise.id]: {
            status: "aborted",
            headline: "Entre na sua conta para enviar o checkpoint verificado",
            detail:
              "Este checkpoint é opcional para visitantes. Acesse Conta para fazer login e ganhar 25 XP verificados.",
          },
        }));
        queueMicrotask(() => {
          feedbackRef?.focus();
        });
        return;
      }

      setRunning(true);
      try {
        const attemptKey = `${exercise.id}:v${String(exercise.version)}:${answer.trim().toLowerCase()}`;
        let submissionId = checkpointSubmissionIds.get(attemptKey);
        if (!submissionId) {
          submissionId =
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `cp-${String(Date.now())}-${String(Math.random()).slice(2)}`;
          checkpointSubmissionIds.set(attemptKey, submissionId);
        }

        const { submitCheckpointToServer } = await import("../api/client");
        const outcome = await submitCheckpointToServer(token, {
          submissionId,
          courseId: currentLesson.courseId,
          lessonId: currentLesson.id,
          exerciseId: exercise.id,
          exerciseVersion: exercise.version,
          answer: answer.trim(),
        });

        if (!outcome.ok) {
          setFeedbackByExercise((prev) => ({
            ...prev,
            [exercise.id]: {
              status: outcome.code === "exercise_version_retired" ? "aborted" : "error",
              headline:
                outcome.code === "exercise_version_retired"
                  ? "Versão do checkpoint atualizada"
                  : "Não foi possível verificar o checkpoint",
              detail: outcome.message,
            },
          }));
          return;
        }

        const data = outcome.data;
        if (data.passed) {
          const xpDetail =
            data.xpAwarded > 0
              ? `${data.feedback} (+${String(data.xpAwarded)} XP verificados · total: ${String(data.verifiedXpTotal)} XP)`
              : `${data.feedback} (XP inicial já concedido · total: ${String(data.verifiedXpTotal)} XP)`;
          setFeedbackByExercise((prev) => ({
            ...prev,
            [exercise.id]: {
              status: "correct",
              headline: "Checkpoint verificado pelo servidor!",
              detail: xpDetail,
            },
          }));
          const nextCompleted = completedIds().includes(exercise.id)
            ? completedIds()
            : [...completedIds(), exercise.id];
          setCompletedIds(nextCompleted);
        } else {
          setFeedbackByExercise((prev) => ({
            ...prev,
            [exercise.id]: {
              status: "incorrect",
              headline: "Resposta ainda não confere",
              detail: data.feedback,
            },
          }));
        }
      } finally {
        setRunning(false);
        queueMicrotask(() => {
          feedbackRef?.focus();
        });
      }
      return;
    }

    runner ??= createPracticeRunner(currentLesson.runner.id, {
      courseId: currentLesson.courseId,
      domHost,
      onStatusChange: setRunPhase,
    });

    const isExecutable = exercise.type === "code-completion" || exercise.type === "code-writing";
    if (isExecutable) {
      setRunning(true);
    }

    try {
      const fixtures = isExecutable ? await loadFixturesForExercise(currentLesson, exercise) : {};
      const result = await evaluatePracticeExercise(exercise, answer, runner, fixtures);
      setFeedbackByExercise((prev) => ({
        ...prev,
        [exercise.id]: result,
      }));

      if (result.status === "correct") {
        const nextCompleted = completedIds().includes(exercise.id)
          ? completedIds()
          : [...completedIds(), exercise.id];
        setCompletedIds(nextCompleted);
        persistPosition(activeIndex(), nextCompleted);
      }
    } finally {
      setRunning(false);
      setRunPhase("idle");
      queueMicrotask(() => {
        feedbackRef?.focus();
      });
    }
  }

  function handleStopRun(): void {
    runner?.stop();
  }

  function handleResetStarter(exercise: PublicExercise): void {
    if (exercise.type !== "code-writing") {
      return;
    }
    updateDraft(exercise, exercise.initialCode);
    flushDraftNow(exercise, exercise.initialCode);
    setFeedbackByExercise((prev) => {
      const copy = { ...prev };
      delete copy[exercise.id];
      return copy;
    });
  }

  return (
    <div class="space-y-8 min-w-0">
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <nav aria-label="Trilha de navegação" class="breadcrumb">
          <ol>
            <li>
              <a href="/">Cursos</a>
            </li>
            <Show when={course()}>
              {(loadedCourse) => (
                <li>
                  <a href={`/cursos/${loadedCourse().id}`}>{loadedCourse().title}</a>
                </li>
              )}
            </Show>
            <Show when={lesson()}>
              {(loadedLesson) => (
                <li>
                  <a
                    href={`/cursos/${loadedLesson().courseId}/licoes/${loadedLesson().id}`}
                    aria-current="page"
                  >
                    {loadedLesson().title}
                  </a>
                </li>
              )}
            </Show>
          </ol>
        </nav>
        <span class="text-(--ink-muted)" data-testid="draft-status">
          {draftStatus()}
        </span>
      </div>

      <Show when={loading()}>
        <div role="status" class="min-h-dvh">
          <p class="text-(--ink-muted)">Carregando lição…</p>
        </div>
      </Show>

      <Show when={loadError()}>
        {(message) => (
          <section
            role="alert"
            class="rounded-xl border border-(--status-error-border) bg-(--status-error-bg) p-4 text-(--status-error-ink)"
          >
            <h1 id="conteudo-principal" tabindex="-1" class="text-xl font-bold">
              Não foi possível abrir a lição
            </h1>
            <p class="mt-2 text-sm">{message()}</p>
          </section>
        )}
      </Show>

      <Show when={lesson()}>
        {(loadedLesson) => (
          <>
            <header class="space-y-4">
              <div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <Show when={adjacentLessons().current}>
                  {(currentRef) => (
                    <span class="rounded-full border border-(--border-subtle) bg-(--surface-card) px-3 py-1 text-(--brand-accent)">
                      Módulo {currentRef().moduleIndex + 1} · {currentRef().moduleTitle}
                    </span>
                  )}
                </Show>
                <Show when={loadedLesson().kind === "challenge"}>
                  <span class="rounded-full border border-(--brand-accent)/40 bg-(--surface-card) px-3 py-1 text-(--brand-accent)">
                    Desafio do módulo
                  </span>
                </Show>
                <span class="rounded-full border border-(--border-subtle) bg-(--surface-card) px-3 py-1 text-(--ink-muted)">
                  Prática local · funciona sem login
                </span>
                <For each={loadedLesson().skills}>
                  {(skill) => (
                    <span class="rounded-full bg-(--surface-subtle) px-3 py-1 text-(--ink-muted)">
                      {skill}
                    </span>
                  )}
                </For>
              </div>

              <h1 id="conteudo-principal" tabindex="-1" class="page-title">
                {loadedLesson().title}
              </h1>
              <p class="text-(--ink-muted)">{loadedLesson().objective}</p>

              <div class="flex flex-wrap items-center gap-3">
                <progress
                  class="h-2.5 w-48 max-w-full overflow-hidden rounded-full"
                  value={completedPracticeCount()}
                  max={requiredPracticeExercises().length}
                  aria-label="Progresso da lição"
                />
                <span class="text-sm font-medium text-(--ink-muted)">
                  {completedPracticeCount()} de {requiredPracticeExercises().length} atividades
                  concluídas
                </span>
              </div>
            </header>

            <Show when={unmetPrerequisites().length > 0}>
              <aside
                aria-labelledby="prereq-heading"
                data-testid="prerequisite-notice"
                class="space-y-2 rounded-2xl border border-(--status-warn-border) bg-(--status-warn-bg) p-4 text-sm text-(--status-warn-ink)"
              >
                <h2 id="prereq-heading" class="font-bold">
                  Pré-requisito recomendado
                </h2>
                <p>Você pode praticar esta lição agora, mas recomendamos concluir antes:</p>
                <ul class="flex flex-wrap gap-2">
                  <For each={unmetPrerequisites()}>
                    {(prereq) => (
                      <li>
                        <a
                          href={prereq.href}
                          class="inline-flex min-h-11 items-center rounded-lg border border-current/30 bg-(--surface-card) px-3 py-1.5 font-semibold text-(--ink-primary) underline-offset-4 hover:underline"
                        >
                          {prereq.title} ({prereq.moduleTitle})
                        </a>
                      </li>
                    )}
                  </For>
                </ul>
              </aside>
            </Show>

            <section
              aria-labelledby="explicacao-heading"
              class="rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6 min-w-0"
            >
              <h2 id="explicacao-heading" class="sr-only">
                Explicação e exemplo resolvido
              </h2>
              <div class="lesson-prose" innerHTML={loadedLesson().explanationHtml} />
            </section>

            <Show when={lessonCompleted()}>
              <section
                data-testid="lesson-complete-banner"
                class="space-y-3 rounded-2xl border border-(--status-success-border) bg-(--status-success-bg) p-5 text-(--status-success-ink)"
              >
                <h2 class="text-lg font-bold">Lição concluída!</h2>
                <p class="text-sm">
                  Você concluiu todas as {requiredPracticeExercises().length} atividades práticas
                  desta lição. Seu progresso está salvo localmente neste navegador.
                </p>
                <div class="flex flex-wrap items-center gap-3 pt-1">
                  <Show when={adjacentLessons().next}>
                    {(nextLesson) => (
                      <a
                        href={nextLesson().ref.href}
                        data-testid="complete-next-lesson-link"
                        class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
                      >
                        {nextLesson().crossesModule
                          ? `Próximo módulo: ${nextLesson().ref.lesson.title}`
                          : `Próxima lição: ${nextLesson().ref.lesson.title}`}
                      </a>
                    )}
                  </Show>
                  <a
                    href={`/cursos/${loadedLesson().courseId}`}
                    class="inline-flex min-h-11 items-center rounded-lg border border-current/30 bg-(--surface-card) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) no-underline"
                  >
                    Ver trilha do curso
                  </a>
                </div>
              </section>
            </Show>

            <section aria-labelledby="atividades-heading" class="space-y-4 min-w-0">
              <h2 id="atividades-heading" class="text-xl font-bold">
                Prática guiada
              </h2>

              <ol class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <For each={loadedLesson().exercises}>
                  {(ex, index) => {
                    const isCurrent = () => activeIndex() === index();
                    const isDone = () => completedIds().includes(ex.id);
                    return (
                      <li>
                        <button
                          type="button"
                          aria-current={isCurrent() ? "step" : undefined}
                          onClick={() => {
                            selectStep(index());
                          }}
                          class={`flex min-h-12 w-full flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-start text-sm transition-colors ${
                            isCurrent()
                              ? "border-(--brand-accent) bg-(--surface-card) font-semibold text-(--ink-primary) ring-2 ring-(--brand-accent)/30"
                              : "border-(--border-subtle) bg-(--surface-card) text-(--ink-muted) hover:bg-(--surface-subtle)"
                          }`}
                        >
                          <span class="flex w-full items-center justify-between gap-2">
                            <span>
                              {index() + 1}. {exerciseTypeLabel(ex)}
                            </span>
                            <Show when={isDone()}>
                              <span class="text-xs font-bold text-(--status-success-ink)">
                                {ex.gradingScope === "server-checkpoint"
                                  ? "Verificado"
                                  : "Concluído"}
                              </span>
                            </Show>
                          </span>
                        </button>
                      </li>
                    );
                  }}
                </For>
              </ol>

              <Show when={activeExercise()}>
                {(exercise) => {
                  const inputId = () => `exercise-input-${exercise().id}`;
                  const feedbackId = () => `exercise-feedback-${exercise().id}`;
                  const isInvalid = () => {
                    const fb = activeFeedback();
                    return fb !== undefined && (fb.status === "incorrect" || fb.status === "error");
                  };

                  return (
                    <article class="space-y-5 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6 min-w-0">
                      <header class="space-y-1">
                        <p class="text-xs font-semibold tracking-wide text-(--brand-accent) uppercase">
                          Atividade {activeIndex() + 1} de {loadedLesson().exercises.length} ·{" "}
                          {exerciseTypeLabel(exercise())}
                        </p>
                        <h3 class="text-lg font-bold">{exercise().title}</h3>
                        <p class="text-(--ink-muted)">{exercise().question}</p>
                      </header>

                      <Switch>
                        <Match when={exercise().type === "multiple-choice"}>
                          {(() => {
                            const ex = exercise();
                            if (ex.type !== "multiple-choice") {
                              return null;
                            }
                            return (
                              <form
                                class="space-y-4"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void handleVerify(ex);
                                }}
                              >
                                <Show when={ex.highlightedCodeHtml}>
                                  {(html) => <div class="code-snippet" innerHTML={html()} />}
                                </Show>

                                <fieldset class="space-y-2.5 border-0 p-0">
                                  <legend class="mb-2 text-sm font-semibold">
                                    Selecione uma alternativa
                                  </legend>
                                  <For each={ex.options}>
                                    {(option) => (
                                      <label class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-(--border-subtle) bg-(--surface-subtle) px-4 py-2.5 text-sm font-medium text-(--ink-primary) has-checked:border-(--brand-accent) has-checked:bg-(--surface-card)">
                                        <input
                                          type="radio"
                                          name={`choice-${ex.id}`}
                                          value={option.id}
                                          checked={activeDraft() === option.id}
                                          onChange={() => {
                                            updateDraft(ex, option.id);
                                          }}
                                          class="size-4 shrink-0"
                                        />
                                        <span>{option.label}</span>
                                      </label>
                                    )}
                                  </For>
                                </fieldset>

                                <button
                                  type="submit"
                                  class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink)"
                                >
                                  Verificar resposta
                                </button>
                              </form>
                            );
                          })()}
                        </Match>

                        <Match when={exercise().type === "text-completion"}>
                          {(() => {
                            const ex = exercise();
                            if (ex.type !== "text-completion") {
                              return null;
                            }
                            const parts = ex.content.split("{{blank}}");
                            return (
                              <form
                                class="space-y-4"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void handleVerify(ex);
                                }}
                              >
                                <p class="rounded-xl border border-(--border-subtle) bg-(--surface-subtle) px-4 py-3 font-mono text-sm">
                                  {parts[0] ?? ""}
                                  <span class="rounded bg-(--surface-card) px-2 py-0.5 font-semibold text-(--brand-accent) underline decoration-dashed">
                                    {activeDraft() || "_____"}
                                  </span>
                                  {parts[1] ?? ""}
                                </p>

                                <div class="space-y-1.5">
                                  <label for={inputId()} class="block text-sm font-semibold">
                                    Palavra para completar a lacuna
                                  </label>
                                  <input
                                    id={inputId()}
                                    type="text"
                                    value={activeDraft()}
                                    aria-invalid={isInvalid() ? "true" : "false"}
                                    aria-describedby={isInvalid() ? feedbackId() : undefined}
                                    autocomplete="off"
                                    autocapitalize="none"
                                    spellcheck={false}
                                    onInput={(event) => {
                                      updateDraft(ex, event.currentTarget.value);
                                    }}
                                    class="w-full max-w-xs rounded-lg border border-(--border-subtle) bg-(--surface-canvas) px-3.5 py-2.5 font-mono text-sm text-(--ink-primary)"
                                  />
                                </div>

                                <button
                                  type="submit"
                                  class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink)"
                                >
                                  Verificar resposta
                                </button>
                              </form>
                            );
                          })()}
                        </Match>

                        <Match when={exercise().type === "code-completion"}>
                          {(() => {
                            const ex = exercise();
                            if (ex.type !== "code-completion") {
                              return null;
                            }
                            return (
                              <form
                                class="space-y-4"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void handleVerify(ex);
                                }}
                              >
                                <div class="code-snippet" innerHTML={ex.highlightedTemplateHtml} />

                                <div class="space-y-1.5">
                                  <label for={inputId()} class="block text-sm font-semibold">
                                    Trecho que substitui <code>{"{{blank}}"}</code>
                                  </label>
                                  <input
                                    id={inputId()}
                                    type="text"
                                    value={activeDraft()}
                                    aria-invalid={isInvalid() ? "true" : "false"}
                                    aria-describedby={isInvalid() ? feedbackId() : undefined}
                                    autocomplete="off"
                                    autocapitalize="none"
                                    spellcheck={false}
                                    onInput={(event) => {
                                      updateDraft(ex, event.currentTarget.value);
                                    }}
                                    class="w-full max-w-xs rounded-lg border border-(--border-subtle) bg-(--surface-canvas) px-3.5 py-2.5 font-mono text-sm text-(--ink-primary)"
                                  />
                                </div>

                                <Show
                                  when={
                                    loadedLesson().runner.id === "dom" ||
                                    loadedLesson().runner.id === "css-dom"
                                  }
                                >
                                  <Loading
                                    fallback={
                                      <div
                                        role="status"
                                        class="rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm text-(--ink-muted)"
                                      >
                                        Carregando prévia isolada…
                                      </div>
                                    }
                                  >
                                    <HtmlPreviewFrame
                                      courseId={loadedLesson().courseId}
                                      mode={loadedLesson().runner.id === "css-dom" ? "css" : "html"}
                                      html={ex.code.replace("{{blank}}", activeDraft())}
                                      parseMode={ex.parseMode ?? "fragment"}
                                      cssFixture={ex.cssFixture}
                                      css={ex.code.replace("{{blank}}", activeDraft())}
                                      onIframeChange={(el) => {
                                        domIframe = el;
                                      }}
                                      onReadyChange={setDomReadyState}
                                      onCssPreferencesChange={(prefs) => {
                                        cssPreviewPreferences = prefs;
                                      }}
                                    />
                                  </Loading>
                                </Show>

                                <div class="flex flex-wrap items-center gap-3">
                                  <button
                                    type="submit"
                                    disabled={running()}
                                    class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) disabled:opacity-60"
                                  >
                                    {running()
                                      ? runPhase() === "loading"
                                        ? "Carregando Python…"
                                        : "Executando…"
                                      : "Executar e verificar"}
                                  </button>
                                  <Show when={running()}>
                                    <button
                                      type="button"
                                      onClick={handleStopRun}
                                      class="inline-flex min-h-11 items-center rounded-lg border border-(--status-warn-border) bg-(--status-warn-bg) px-4 py-2.5 text-sm font-semibold text-(--status-warn-ink)"
                                    >
                                      Parar execução
                                    </button>
                                  </Show>
                                </div>
                              </form>
                            );
                          })()}
                        </Match>

                        <Match when={exercise().type === "code-writing"}>
                          {(() => {
                            const ex = exercise();
                            if (ex.type !== "code-writing") {
                              return null;
                            }
                            return (
                              <div class="space-y-4 min-w-0">
                                <ul class="list-disc space-y-1 ps-5 text-sm text-(--ink-muted)">
                                  <For each={ex.instructions}>
                                    {(instruction) => <li>{instruction}</li>}
                                  </For>
                                </ul>

                                <Loading
                                  fallback={
                                    <div
                                      role="status"
                                      class="rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm text-(--ink-muted)"
                                    >
                                      Carregando editor de código…
                                    </div>
                                  }
                                >
                                  <CodeEditor
                                    value={activeDraft()}
                                    language={ex.language}
                                    onChange={(nextCode) => {
                                      updateDraft(ex, nextCode);
                                    }}
                                    ariaLabel={`Editor de código para ${ex.title}`}
                                  />
                                </Loading>

                                <Show
                                  when={
                                    loadedLesson().runner.id === "dom" ||
                                    loadedLesson().runner.id === "css-dom"
                                  }
                                >
                                  <Loading
                                    fallback={
                                      <div
                                        role="status"
                                        class="rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm text-(--ink-muted)"
                                      >
                                        Carregando prévia isolada…
                                      </div>
                                    }
                                  >
                                    <HtmlPreviewFrame
                                      courseId={loadedLesson().courseId}
                                      mode={loadedLesson().runner.id === "css-dom" ? "css" : "html"}
                                      html={activeDraft()}
                                      parseMode={ex.parseMode ?? "fragment"}
                                      cssFixture={ex.cssFixture}
                                      css={activeDraft()}
                                      onIframeChange={(el) => {
                                        domIframe = el;
                                      }}
                                      onReadyChange={setDomReadyState}
                                      onCssPreferencesChange={(prefs) => {
                                        cssPreviewPreferences = prefs;
                                      }}
                                    />
                                  </Loading>
                                </Show>

                                <div class="flex flex-wrap items-center gap-3">
                                  <button
                                    type="button"
                                    disabled={running()}
                                    onClick={() => {
                                      void handleVerify(ex);
                                    }}
                                    class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) disabled:opacity-60"
                                  >
                                    {running()
                                      ? runPhase() === "loading"
                                        ? "Carregando Python…"
                                        : "Executando…"
                                      : "Executar testes"}
                                  </button>
                                  <Show when={running()}>
                                    <button
                                      type="button"
                                      onClick={handleStopRun}
                                      class="inline-flex min-h-11 items-center rounded-lg border border-(--status-warn-border) bg-(--status-warn-bg) px-4 py-2.5 text-sm font-semibold text-(--status-warn-ink)"
                                    >
                                      Parar execução
                                    </button>
                                  </Show>
                                  <button
                                    type="button"
                                    disabled={running()}
                                    onClick={() => {
                                      handleResetStarter(ex);
                                    }}
                                    class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-canvas) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) disabled:opacity-60"
                                  >
                                    Restaurar código inicial
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </Match>
                      </Switch>

                      <Show when={activeFeedback()}>
                        {(fb) => (
                          <div
                            id={feedbackId()}
                            ref={(el) => {
                              feedbackRef = el;
                            }}
                            tabindex="-1"
                            role="status"
                            aria-live="polite"
                            data-testid="exercise-feedback"
                            class={`space-y-3 rounded-xl border p-4 ${feedbackClasses(fb().status)}`}
                          >
                            <p class="text-sm font-bold">{fb().headline}</p>
                            <p class="text-sm">{fb().detail}</p>

                            <Show when={fb().table}>
                              {(tableResult) => (
                                <SqlResultTable
                                  id={`sql-table-${exercise().id}`}
                                  table={tableResult()}
                                />
                              )}
                            </Show>

                            <Show when={(fb().caseResults?.length ?? 0) > 0}>
                              <ul class="space-y-2 text-xs">
                                <For each={fb().caseResults}>
                                  {(tc) => (
                                    <li class="rounded-lg border border-current/25 bg-(--surface-card) px-3 py-2 text-(--ink-primary)">
                                      <p class="font-semibold">
                                        {tc.passed ? "Passou" : "Falhou"} · {tc.label}
                                      </p>
                                      <Show when={!tc.passed}>
                                        <p class="mt-1 font-mono text-(--ink-muted)">
                                          {tc.error ??
                                            `Esperado: ${JSON.stringify(tc.expected)} · Obtido: ${JSON.stringify(tc.actual)}`}
                                        </p>
                                      </Show>
                                    </li>
                                  )}
                                </For>
                              </ul>
                            </Show>

                            <Show when={(fb().output?.length ?? 0) > 0}>
                              <div class="rounded-lg border border-current/25 bg-(--surface-card) p-3 text-(--ink-primary)">
                                <p class="text-xs font-semibold">Saída do console</p>
                                <pre class="mt-1 overflow-x-auto font-mono text-xs">
                                  {(fb().output ?? []).join("\n")}
                                </pre>
                              </div>
                            </Show>

                            <div class="flex flex-wrap gap-2 pt-1">
                              <Show
                                when={
                                  fb().status === "correct" &&
                                  activeIndex() + 1 < loadedLesson().exercises.length
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    selectStep(activeIndex() + 1);
                                  }}
                                  class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2 text-sm font-semibold text-(--brand-accent-ink)"
                                >
                                  Próximo exercício
                                </button>
                              </Show>
                              <Show when={fb().status === "timeout" || fb().status === "aborted"}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleVerify(exercise());
                                  }}
                                  class="inline-flex min-h-11 items-center rounded-lg border border-current px-4 py-2 text-sm font-semibold"
                                >
                                  Tentar novamente
                                </button>
                              </Show>
                            </div>
                          </div>
                        )}
                      </Show>

                      <div class="space-y-3 pt-2">
                        <Show when={exercise().hint}>
                          {(hintText) => (
                            <LessonHintDisclosure title="Ver dica">
                              <p>{hintText()}</p>
                            </LessonHintDisclosure>
                          )}
                        </Show>

                        <Show when={exercise().workedSolution}>
                          {(solution) => (
                            <LessonHintDisclosure title="Ver solução comentada">
                              <p>{solution().explanation}</p>
                              <Show when={solution().answer}>
                                {(ans) => (
                                  <p>
                                    Resposta esperada: <code>{ans()}</code>
                                  </p>
                                )}
                              </Show>
                              <Show when={solution().highlightedCodeHtml}>
                                {(html) => <div class="code-snippet" innerHTML={html()} />}
                              </Show>
                            </LessonHintDisclosure>
                          )}
                        </Show>
                      </div>
                    </article>
                  );
                }}
              </Show>
            </section>

            <nav
              aria-label="Navegação entre lições"
              data-testid="lesson-adjacent-nav"
              class="flex flex-wrap items-stretch justify-between gap-3 border-t border-(--border-subtle) pt-6"
            >
              <div class="min-w-0">
                <Show when={adjacentLessons().previous}>
                  {(prev) => (
                    <a
                      href={prev().ref.href}
                      data-testid="lesson-prev-link"
                      class="inline-flex min-h-11 flex-col justify-center rounded-xl border border-(--border-subtle) bg-(--surface-card) px-4 py-2.5 text-sm no-underline hover:bg-(--surface-subtle)"
                    >
                      <span class="text-xs font-semibold text-(--ink-muted)">
                        {prev().crossesModule
                          ? `← Módulo anterior (${prev().ref.moduleTitle})`
                          : "← Lição anterior"}
                      </span>
                      <span class="font-semibold text-(--ink-primary)">
                        {prev().ref.lesson.title}
                      </span>
                    </a>
                  )}
                </Show>
              </div>

              <div class="flex flex-wrap items-center gap-3">
                <a
                  href={`/cursos/${loadedLesson().courseId}`}
                  class="inline-flex min-h-11 items-center rounded-xl border border-(--border-subtle) bg-(--surface-card) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) no-underline hover:bg-(--surface-subtle)"
                >
                  Ver todos os módulos
                </a>

                <Show when={adjacentLessons().next}>
                  {(next) => (
                    <a
                      href={next().ref.href}
                      data-testid="lesson-next-link"
                      class="inline-flex min-h-11 flex-col justify-center rounded-xl border border-(--brand-accent) bg-(--surface-card) px-4 py-2.5 text-end text-sm no-underline hover:bg-(--surface-subtle)"
                    >
                      <span class="text-xs font-semibold text-(--brand-accent)">
                        {next().crossesModule
                          ? `Próximo módulo (${next().ref.moduleTitle}) →`
                          : "Próxima lição →"}
                      </span>
                      <span class="font-semibold text-(--ink-primary)">
                        {next().ref.lesson.title}
                      </span>
                    </a>
                  )}
                </Show>
              </div>
            </nav>
          </>
        )}
      </Show>
    </div>
  );
}
