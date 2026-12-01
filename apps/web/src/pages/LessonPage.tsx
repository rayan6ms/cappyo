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
import { Cappy } from "../components/Cappy";
import {
  BookOpenIcon,
  CheckIcon,
  HeartIcon,
  RotateCcwIcon,
  SparklesIcon,
  XIcon,
} from "../components/Icons";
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
import { HEARTS_PER_LESSON, notifyLearnerStatsChanged, XP_PER_EXERCISE } from "../lib/learnerStats";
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

function exerciseInstruction(exercise: PublicExercise): string {
  if (exercise.gradingScope === "server-checkpoint") {
    return "Checkpoint verificado";
  }
  switch (exercise.type) {
    case "multiple-choice":
      return "Escolha a resposta certa";
    case "text-completion":
      return "Complete a frase";
    case "code-completion":
      return "Complete o código";
    case "code-writing":
      return "Escreva o código";
    default:
      return "Atividade prática";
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
  const [hearts, setHearts] = createSignal(HEARTS_PER_LESSON);
  const [mistakes, setMistakes] = createSignal(0);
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
      setHearts(HEARTS_PER_LESSON);
      setMistakes(0);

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

  const progressPercentage = createMemo(() => {
    const total = requiredPracticeExercises().length;
    if (total === 0) {
      return 0;
    }
    return Math.round((completedPracticeCount() / total) * 100);
  });

  const lessonCompleted = createMemo(() => {
    const required = requiredPracticeExercises();
    if (required.length === 0) {
      return false;
    }
    return required.every((ex) => completedIds().includes(ex.id));
  });

  const accuracyPercentage = createMemo(() => {
    const total = Math.max(1, completedPracticeCount() + mistakes());
    return Math.round((completedPracticeCount() / total) * 100);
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
      }).then(() => {
        notifyLearnerStatsChanged();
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
    }).then(() => {
      notifyLearnerStatsChanged();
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
          notifyLearnerStatsChanged();
        } else {
          setMistakes((m) => m + 1);
          setHearts((h) => Math.max(1, h - 1));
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
      } else if (result.status === "incorrect" || result.status === "error") {
        setMistakes((m) => m + 1);
        setHearts((h) => Math.max(1, h - 1));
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

  function exitHref(): string {
    const id = params.courseId;
    return id ? `/cursos/${id}` : "/";
  }

  return (
    <div class="cappy-lesson-shell">
      <header class="cappy-lesson-topbar">
        <div class="cappy-lesson-topbar-inner">
          <a
            href={exitHref()}
            class="cappy-lesson-close"
            aria-label="Sair da lição"
            title="Sair da lição"
          >
            <XIcon size={24} />
          </a>

          <div
            class="cappy-glossy-track flex-1"
            role="progressbar"
            aria-valuenow={progressPercentage()}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso da lição"
          >
            <div
              class="cappy-glossy-fill"
              style={{
                width: `${String(progressPercentage())}%`,
                "--bar-color": "#10b981",
              }}
            />
          </div>

          <span class="min-w-11 text-end text-sm font-extrabold text-(--ink-muted)">
            {completedPracticeCount()} / {requiredPracticeExercises().length}
          </span>

          <span
            class="cappy-lesson-hearts"
            aria-label={`${String(hearts())} vidas restantes`}
            title="Vidas nesta sessão"
          >
            <HeartIcon size={22} filled />
            <span>{hearts()}</span>
          </span>
        </div>
      </header>

      <div class="mx-auto flex w-full max-w-[880px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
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

          <span class="text-xs font-bold text-(--ink-muted)" data-testid="draft-status">
            {draftStatus()}
          </span>
        </div>

        <Show when={loading()}>
          <div role="status" class="min-h-dvh">
            <div class="cappy-card py-12 text-center">
              <p class="text-sm font-bold text-(--ink-muted)">Carregando lição…</p>
            </div>
          </div>
        </Show>

        <Show when={loadError()}>
          {(message) => (
            <section
              role="alert"
              class="rounded-2xl border-2 border-(--status-error-border) bg-(--status-error-bg) p-5 text-(--status-error-ink)"
            >
              <h1 id="conteudo-principal" tabindex="-1" class="text-xl font-black">
                Não foi possível abrir a lição
              </h1>
              <p class="mt-2 text-sm font-semibold">{message()}</p>
            </section>
          )}
        </Show>

        <Show when={lesson()}>
          {(loadedLesson) => (
            <>
              <header class="space-y-3">
                <div class="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                  <Show when={adjacentLessons().current}>
                    {(currentRef) => (
                      <span class="rounded-full border-2 border-(--cappy-violet-border) bg-(--cappy-violet-light) px-3 py-1 text-(--cappy-violet-hover)">
                        Módulo {currentRef().moduleIndex + 1} · {currentRef().moduleTitle}
                      </span>
                    )}
                  </Show>
                  <Show when={loadedLesson().kind === "challenge"}>
                    <span class="rounded-full border-2 border-(--cappy-warning-bright) bg-(--cappy-warning-light) px-3 py-1 text-(--cappy-warning-ink)">
                      Desafio do módulo
                    </span>
                  </Show>
                  <span class="rounded-full bg-(--surface-subtle) px-3 py-1 text-(--ink-muted)">
                    {completedPracticeCount()} de {requiredPracticeExercises().length} atividades
                    concluídas
                  </span>
                </div>

                <h1 id="conteudo-principal" tabindex="-1" class="page-title">
                  {loadedLesson().title}
                </h1>
                <p class="m-0 text-base font-semibold text-(--ink-muted)">
                  {loadedLesson().objective}
                </p>
              </header>

              <Show when={unmetPrerequisites().length > 0}>
                <aside
                  aria-labelledby="prereq-heading"
                  data-testid="prerequisite-notice"
                  class="space-y-2 rounded-2xl border-2 border-(--status-warn-border) bg-(--status-warn-bg) p-4 text-sm text-(--status-warn-ink)"
                >
                  <h2 id="prereq-heading" class="text-base font-extrabold">
                    Pré-requisito recomendado
                  </h2>
                  <p class="m-0 font-semibold">
                    Você pode praticar esta lição agora, mas recomendamos concluir antes:
                  </p>
                  <ul class="m-0 flex list-none flex-wrap gap-2 p-0">
                    <For each={unmetPrerequisites()}>
                      {(prereq) => (
                        <li>
                          <a
                            href={prereq.href}
                            class="inline-flex min-h-10 items-center rounded-xl border-2 border-(--status-warn-border) bg-white px-3 py-1.5 font-extrabold text-(--ink-primary) no-underline hover:bg-(--surface-subtle)"
                          >
                            {prereq.title} ({prereq.moduleTitle})
                          </a>
                        </li>
                      )}
                    </For>
                  </ul>
                </aside>
              </Show>

              <section aria-labelledby="explicacao-heading" class="cappy-card min-w-0 space-y-3">
                <div class="flex items-center gap-2 text-(--cappy-violet)">
                  <BookOpenIcon size={20} />
                  <h2 id="explicacao-heading" class="m-0 text-base font-black text-(--ink-primary)">
                    Explicação e exemplo resolvido
                  </h2>
                </div>
                <div class="lesson-prose" innerHTML={loadedLesson().explanationHtml} />
              </section>

              <Show when={lessonCompleted()}>
                <section
                  data-testid="lesson-complete-banner"
                  class="mx-auto flex w-full max-w-[560px] flex-col items-center gap-5 rounded-3xl border-2 border-(--cappy-success-bright) bg-(--surface-card) p-6 text-center shadow-md sm:p-8"
                >
                  <Cappy humor="concluida" tamanho={180} />

                  <div class="space-y-1">
                    <h2 class="text-2xl font-black text-(--ink-primary)">Lição concluída!</h2>
                    <p class="m-0 text-sm font-semibold text-(--ink-muted)">
                      Você concluiu todas as {requiredPracticeExercises().length} atividades
                      práticas desta lição. Seu progresso está salvo localmente neste navegador.
                    </p>
                  </div>

                  <div class="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">
                    <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-3">
                      <span class="text-xl font-black text-(--cappy-violet)">
                        {accuracyPercentage()}%
                      </span>
                      <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
                        Precisão
                      </span>
                    </div>
                    <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-3">
                      <span class="inline-flex items-center gap-1 text-xl font-black text-(--cappy-violet)">
                        <SparklesIcon size={18} />
                        {completedPracticeCount() * XP_PER_EXERCISE}
                      </span>
                      <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
                        XP ganhos
                      </span>
                    </div>
                    <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-3">
                      <span class="text-xl font-black text-(--cappy-success)">
                        {completedPracticeCount()}
                      </span>
                      <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
                        Acertos
                      </span>
                    </div>
                    <div class="flex flex-col items-center gap-1 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-3">
                      <span class="text-xl font-black text-(--cappy-danger)">{mistakes()}</span>
                      <span class="text-[11px] font-extrabold tracking-wide text-(--ink-muted) uppercase">
                        Erros
                      </span>
                    </div>
                  </div>

                  <div class="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
                    <Show when={adjacentLessons().next}>
                      {(nextLesson) => (
                        <a
                          href={nextLesson().ref.href}
                          data-testid="complete-next-lesson-link"
                          class="btn-3d btn-3d-violet"
                        >
                          {nextLesson().crossesModule
                            ? `Próximo módulo: ${nextLesson().ref.lesson.title}`
                            : `Próxima lição: ${nextLesson().ref.lesson.title}`}
                        </a>
                      )}
                    </Show>
                    <a href={`/cursos/${loadedLesson().courseId}`} class="btn-3d btn-3d-outline">
                      Ver trilha do curso
                    </a>
                  </div>
                </section>
              </Show>

              <section aria-labelledby="atividades-heading" class="min-w-0 space-y-5">
                <h2 id="atividades-heading" class="text-xl font-black text-(--ink-primary)">
                  Prática guiada
                </h2>

                <ol class="m-0 grid list-none gap-2.5 p-0 sm:grid-cols-2 lg:grid-cols-4">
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
                            class={`flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl border-2 px-3.5 py-2.5 text-start text-sm font-extrabold transition-all ${
                              isCurrent()
                                ? "border-(--cappy-violet) bg-(--cappy-violet-light) text-(--cappy-violet-ink) shadow-[0_3px_0_#c4b5fd]"
                                : isDone()
                                  ? "border-(--cappy-success-bright) bg-(--cappy-success-light) text-(--cappy-success-ink)"
                                  : "border-(--border-subtle) bg-(--surface-card) text-(--ink-muted) hover:bg-(--surface-subtle)"
                            }`}
                          >
                            <span>
                              {index() + 1}. {exerciseTypeLabel(ex)}
                            </span>
                            <Show when={isDone()}>
                              <span
                                class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-(--cappy-success) text-white"
                                aria-label="Concluído"
                              >
                                <CheckIcon size={12} />
                              </span>
                            </Show>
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
                      return (
                        fb !== undefined && (fb.status === "incorrect" || fb.status === "error")
                      );
                    };

                    return (
                      <article class="min-w-0 space-y-6 rounded-3xl border-2 border-(--border-subtle) bg-(--surface-card) p-5 sm:p-7">
                        <header class="space-y-4">
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <p class="m-0 text-xl font-black text-(--ink-primary) sm:text-2xl">
                              {exerciseInstruction(exercise())}
                            </p>
                            <span class="rounded-full bg-(--cappy-primary-light) px-3 py-1 text-xs font-extrabold text-(--cappy-primary-edge)">
                              Atividade {activeIndex() + 1} de {loadedLesson().exercises.length}
                            </span>
                          </div>

                          <div class="flex items-end gap-3">
                            <picture class="w-20 shrink-0 select-none sm:w-26">
                              <source srcset="/cappy/cappy-notebook.webp" type="image/webp" />
                              <img
                                src="/cappy/cappy-notebook.png"
                                alt=""
                                width="104"
                                height="95"
                                draggable={false}
                                loading="lazy"
                                decoding="async"
                                class="block h-auto w-full"
                              />
                            </picture>
                            <div class="cappy-balao mb-3">
                              <h3 class="m-0 text-sm font-extrabold text-(--cappy-violet-hover)">
                                {exercise().title}
                              </h3>
                              <p class="mt-1 mb-0 text-base font-bold leading-snug text-(--ink-primary)">
                                {exercise().question}
                              </p>
                            </div>
                          </div>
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
                                  class="space-y-5"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    void handleVerify(ex);
                                  }}
                                >
                                  <Show when={ex.highlightedCodeHtml}>
                                    {(html) => <div class="code-snippet" innerHTML={html()} />}
                                  </Show>

                                  <fieldset class="border-0 p-0">
                                    <legend class="mb-3 text-sm font-extrabold text-(--ink-muted)">
                                      Selecione uma alternativa
                                    </legend>
                                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                                      <For each={ex.options}>
                                        {(option, optionIndex) => {
                                          const letter = () =>
                                            String.fromCharCode(65 + optionIndex());
                                          const isSelected = () => activeDraft() === option.id;
                                          const optionStateClass = () => {
                                            const currentFb = activeFeedback();
                                            if (!currentFb || !isSelected()) {
                                              return "";
                                            }
                                            return currentFb.status === "correct"
                                              ? "is-correct"
                                              : "is-incorrect";
                                          };

                                          return (
                                            <label class={`cappy-mc-option ${optionStateClass()}`}>
                                              <input
                                                type="radio"
                                                name={`choice-${ex.id}`}
                                                value={option.id}
                                                checked={isSelected()}
                                                onChange={() => {
                                                  updateDraft(ex, option.id);
                                                }}
                                                class="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
                                              />
                                              <span class="cappy-key-badge" aria-hidden="true">
                                                {letter()}
                                              </span>
                                              <span class="flex-1 text-base font-bold text-(--ink-primary)">
                                                {option.label}
                                              </span>
                                            </label>
                                          );
                                        }}
                                      </For>
                                    </div>
                                  </fieldset>

                                  <div class="flex flex-wrap items-center gap-3">
                                    <button type="submit" class="btn-3d btn-3d-primary">
                                      Verificar resposta
                                    </button>
                                  </div>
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
                                  class="space-y-5"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    void handleVerify(ex);
                                  }}
                                >
                                  <div class="space-y-4 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-5">
                                    <p class="m-0 flex flex-wrap items-center gap-2 text-lg font-bold leading-relaxed text-(--ink-primary)">
                                      <span>{parts[0] ?? ""}</span>
                                      <span class="rounded-lg border-2 border-dashed border-(--cappy-primary-strong) bg-(--cappy-primary-light) px-3 py-0.5 font-mono text-base font-extrabold text-(--cappy-primary-edge)">
                                        {activeDraft() || "_____"}
                                      </span>
                                      <span>{parts[1] ?? ""}</span>
                                    </p>

                                    <div class="space-y-1.5">
                                      <label
                                        for={inputId()}
                                        class="block text-sm font-extrabold text-(--ink-primary)"
                                      >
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
                                        placeholder="Digite sua resposta…"
                                        onInput={(event) => {
                                          updateDraft(ex, event.currentTarget.value);
                                        }}
                                        class="cappy-blank-input w-full"
                                      />
                                    </div>
                                  </div>

                                  <button type="submit" class="btn-3d btn-3d-primary">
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
                                  class="space-y-5"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    void handleVerify(ex);
                                  }}
                                >
                                  <div class="cappy-code-window">
                                    <div class="cappy-code-window-bar">
                                      <div class="cappy-window-dots" aria-hidden="true">
                                        <span class="cappy-window-dot bg-[#f38ba8]" />
                                        <span class="cappy-window-dot bg-[#f9e2af]" />
                                        <span class="cappy-window-dot bg-[#a6e3a1]" />
                                      </div>
                                      <span class="cappy-code-window-lang">
                                        {ex.language.toUpperCase()}
                                      </span>
                                    </div>

                                    <div innerHTML={ex.highlightedTemplateHtml} />

                                    <div class="border-t border-[#313244] bg-[#181825] p-4">
                                      <label
                                        for={inputId()}
                                        class="mb-2 block text-xs font-extrabold text-[#cdd6f4]"
                                      >
                                        Trecho que substitui{" "}
                                        <code class="rounded bg-[#313244] px-1.5 py-0.5 text-[#89b4fa]">
                                          {"{{blank}}"}
                                        </code>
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
                                        placeholder="____"
                                        onInput={(event) => {
                                          updateDraft(ex, event.currentTarget.value);
                                        }}
                                        class="cappy-code-blank-input w-full max-w-sm"
                                      />
                                    </div>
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
                                          class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm font-bold text-(--ink-muted)"
                                        >
                                          Carregando prévia isolada…
                                        </div>
                                      }
                                    >
                                      <HtmlPreviewFrame
                                        courseId={loadedLesson().courseId}
                                        mode={
                                          loadedLesson().runner.id === "css-dom" ? "css" : "html"
                                        }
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
                                      class="btn-3d btn-3d-primary"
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
                                        class="btn-3d btn-3d-warning"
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
                                <div class="min-w-0 space-y-5">
                                  <Show when={ex.instructions.length > 0}>
                                    <div class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-4">
                                      <p class="mb-2 text-xs font-extrabold tracking-wide text-(--cappy-violet-hover) uppercase">
                                        Requisitos
                                      </p>
                                      <ul class="m-0 list-disc space-y-1.5 ps-5 text-sm font-semibold text-(--ink-primary)">
                                        <For each={ex.instructions}>
                                          {(instruction) => <li>{instruction}</li>}
                                        </For>
                                      </ul>
                                    </div>
                                  </Show>

                                  <Loading
                                    fallback={
                                      <div
                                        role="status"
                                        class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm font-bold text-(--ink-muted)"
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
                                          class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm font-bold text-(--ink-muted)"
                                        >
                                          Carregando prévia isolada…
                                        </div>
                                      }
                                    >
                                      <HtmlPreviewFrame
                                        courseId={loadedLesson().courseId}
                                        mode={
                                          loadedLesson().runner.id === "css-dom" ? "css" : "html"
                                        }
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
                                      class="btn-3d btn-3d-primary"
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
                                        class="btn-3d btn-3d-warning"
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
                                      class="btn-3d btn-3d-outline"
                                    >
                                      <RotateCcwIcon size={16} />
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
                              class={`space-y-4 rounded-2xl border-2 p-5 ${feedbackClasses(fb().status)}`}
                            >
                              <div class="flex items-start gap-4">
                                <Cappy
                                  humor={fb().status === "correct" ? "acertou" : "errou"}
                                  tamanho={84}
                                  class="hidden sm:flex"
                                />
                                <div class="min-w-0 flex-1 space-y-1">
                                  <p class="m-0 text-lg font-black">{fb().headline}</p>
                                  <p class="m-0 text-sm font-semibold">{fb().detail}</p>
                                </div>
                              </div>

                              <Show when={fb().table}>
                                {(tableResult) => (
                                  <SqlResultTable
                                    id={`sql-table-${exercise().id}`}
                                    table={tableResult()}
                                  />
                                )}
                              </Show>

                              <Show when={(fb().caseResults?.length ?? 0) > 0}>
                                <ul class="m-0 list-none space-y-2 p-0 text-xs">
                                  <For each={fb().caseResults}>
                                    {(tc) => (
                                      <li class="rounded-xl border-2 border-current/20 bg-white px-3.5 py-2.5 text-(--ink-primary)">
                                        <p class="m-0 font-extrabold">
                                          {tc.passed ? "Passou" : "Falhou"} · {tc.label}
                                        </p>
                                        <Show when={!tc.passed}>
                                          <p class="mt-1 mb-0 font-mono text-(--ink-muted)">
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
                                <div class="rounded-xl border-2 border-current/20 bg-[#1e1e2e] p-3.5 text-[#cdd6f4]">
                                  <p class="m-0 text-xs font-extrabold text-[#a6adc8]">
                                    Saída do console
                                  </p>
                                  <pre class="mt-1.5 mb-0 overflow-x-auto font-mono text-xs">
                                    {(fb().output ?? []).join("\n")}
                                  </pre>
                                </div>
                              </Show>

                              <div class="flex flex-wrap gap-3 pt-1">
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
                                    class="btn-3d btn-3d-success"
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
                                    class="btn-3d btn-3d-outline"
                                  >
                                    Tentar novamente
                                  </button>
                                </Show>
                              </div>
                            </div>
                          )}
                        </Show>

                        <div class="space-y-3 pt-1">
                          <Show when={exercise().hint}>
                            {(hintText) => (
                              <LessonHintDisclosure title="Ver dica">
                                <p class="m-0">{hintText()}</p>
                              </LessonHintDisclosure>
                            )}
                          </Show>

                          <Show when={exercise().workedSolution}>
                            {(solution) => (
                              <LessonHintDisclosure title="Ver solução comentada">
                                <p class="m-0">{solution().explanation}</p>
                                <Show when={solution().answer}>
                                  {(ans) => (
                                    <p class="m-0">
                                      Resposta esperada:{" "}
                                      <code class="rounded bg-(--cappy-primary-light) px-1.5 py-0.5 font-mono font-bold text-(--cappy-primary-edge)">
                                        {ans()}
                                      </code>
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
                class="flex flex-wrap items-stretch justify-between gap-3 border-t-2 border-(--border-subtle) pt-6"
              >
                <div class="min-w-0">
                  <Show when={adjacentLessons().previous}>
                    {(prev) => (
                      <a
                        href={prev().ref.href}
                        data-testid="lesson-prev-link"
                        class="inline-flex min-h-12 flex-col justify-center rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) px-4 py-2.5 text-sm no-underline hover:bg-(--surface-subtle)"
                      >
                        <span class="text-xs font-extrabold text-(--ink-muted)">
                          {prev().crossesModule
                            ? `← Módulo anterior (${prev().ref.moduleTitle})`
                            : "← Lição anterior"}
                        </span>
                        <span class="font-extrabold text-(--ink-primary)">
                          {prev().ref.lesson.title}
                        </span>
                      </a>
                    )}
                  </Show>
                </div>

                <div class="flex flex-wrap items-center gap-3">
                  <a
                    href={`/cursos/${loadedLesson().courseId}`}
                    class="btn-3d btn-3d-outline text-xs"
                  >
                    Ver todos os módulos
                  </a>

                  <Show when={adjacentLessons().next}>
                    {(next) => (
                      <a
                        href={next().ref.href}
                        data-testid="lesson-next-link"
                        class="inline-flex min-h-12 flex-col justify-center rounded-2xl border-2 border-(--cappy-violet) bg-(--cappy-violet-light) px-4 py-2.5 text-end text-sm no-underline hover:brightness-98"
                      >
                        <span class="text-xs font-extrabold text-(--cappy-violet-hover)">
                          {next().crossesModule
                            ? `Próximo módulo (${next().ref.moduleTitle}) →`
                            : "Próxima lição →"}
                        </span>
                        <span class="font-extrabold text-(--cappy-violet-ink)">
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
    </div>
  );
}
