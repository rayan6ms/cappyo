import type {
  PublicCatalogCourse,
  PublicExercise,
  PublicLessonDocument,
} from "@cappyo/content-build/types";
import { useParams } from "@solidjs/router";
import { Radio, RadioGroup } from "@ui-sdk/solid/radio";
import { useShortcut, useShortcutHint } from "@ui-sdk/solid/shortcuts";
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
import { getAuthState, getInMemoryApiToken } from "../auth/authSignal";
import { CappyLoading } from "../components/CappyLoading";
import {
  BookOpenIcon,
  CheckIcon,
  FlameIcon,
  HeartIcon,
  RotateCcwIcon,
  XIcon,
} from "../components/Icons";
import { fetchCatalog, fetchFixtureText, fetchLessonByIds } from "../lib/contentClient";
import {
  getAdjacentLessons,
  getUnmetPrerequisites,
  lessonProgressKey,
  loadActiveActorProgressMap,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import type { ExerciseFeedback } from "../lib/exerciseGrader";
import { HEARTS_PER_LESSON, notifyLearnerStatsChanged, XP_PER_EXERCISE } from "../lib/learnerStats";
import type { CssPreviewPreferences, DomPlaygroundHost } from "../runners/domRunner";
import type { PracticeRunner } from "../runners/types";
import {
  loadLessonDrafts,
  loadLessonProgress,
  saveExerciseDraft,
  saveLessonProgress,
} from "../storage/guestStore";

const CodeEditor = lazy(() => import("../components/CodeEditor"));
const HtmlPreviewFrame = lazy(() => import("../components/HtmlPreviewFrame"));
const LessonGuideDrawer = lazy(() => import("../components/LessonGuideDrawer"));
const LessonCelebrationCard = lazy(() => import("../components/LessonCelebrationCard"));
const Cappy = lazy(() => import("../components/Cappy").then((mod) => ({ default: mod.Cappy })));
const LessonHintDisclosure = lazy(() =>
  import("../components/LessonHintDisclosure").then((mod) => ({
    default: mod.LessonHintDisclosure,
  })),
);
const SqlResultTable = lazy(() =>
  import("../components/SqlResultTable").then((mod) => ({ default: mod.SqlResultTable })),
);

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

function runnerLoadingLabel(runnerId: string): string {
  switch (runnerId) {
    case "pyodide":
      return "Carregando Python…";
    case "sqljs":
      return "Carregando SQL…";
    case "quickjs":
      return "Carregando JavaScript…";
    case "dom":
    case "css-dom":
      return "Carregando prévia…";
    default:
      return "Carregando…";
  }
}

function asMultipleChoice(
  ex: PublicExercise,
): Extract<PublicExercise, { type: "multiple-choice" }> | undefined {
  return ex.type === "multiple-choice" ? ex : undefined;
}

function asTextCompletion(
  ex: PublicExercise,
): Extract<PublicExercise, { type: "text-completion" }> | undefined {
  return ex.type === "text-completion" ? ex : undefined;
}

function asCodeCompletion(
  ex: PublicExercise,
): Extract<PublicExercise, { type: "code-completion" }> | undefined {
  return ex.type === "code-completion" ? ex : undefined;
}

function asCodeWriting(
  ex: PublicExercise,
): Extract<PublicExercise, { type: "code-writing" }> | undefined {
  return ex.type === "code-writing" ? ex : undefined;
}

function defaultDraftFor(exercise: PublicExercise): string {
  return exercise.type === "code-writing" ? exercise.initialCode : "";
}

function dockStateClass(status: ExerciseFeedback["status"] | undefined): string {
  if (!status) {
    return "";
  }
  if (status === "correct") {
    return "is-correct";
  }
  if (status === "timeout" || status === "aborted") {
    return "is-warn";
  }
  return "is-incorrect";
}

async function persistDraftForActiveActor(input: {
  courseId: string;
  lessonId: string;
  exerciseId: string;
  exerciseVersion: number;
  value: string;
}): Promise<void> {
  const auth = getAuthState();
  const accountId = auth.status === "authenticated" ? auth.user?.userId : undefined;
  if (accountId) {
    const { saveAccountDraft } = await import("../storage/accountStore");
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
  const [failedAttemptsByExercise, setFailedAttemptsByExercise] = createSignal<
    Record<string, number>
  >({});
  const [hearts, setHearts] = createSignal(HEARTS_PER_LESSON);
  const [mistakes, setMistakes] = createSignal(0);
  const [comboCount, setComboCount] = createSignal(0);
  const [running, setRunning] = createSignal(false);
  const [runPhase, setRunPhase] = createSignal<"idle" | "loading" | "running">("idle");
  const [guideOpen, setGuideOpen] = createSignal(false);
  const [guideMounted, setGuideMounted] = createSignal(false);
  const [hintOpen, setHintOpen] = createSignal(false);
  const [showCelebration, setShowCelebration] = createSignal(false);
  const checkpointSubmissionIds = new Map<string, string>();
  const dirtyExerciseIds = new Set<string>();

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
      dirtyExerciseIds.clear();
      setLoading(true);
      setLoadError(undefined);
      setFeedbackByExercise({});
      setFailedAttemptsByExercise({});
      setHearts(HEARTS_PER_LESSON);
      setMistakes(0);
      setComboCount(0);
      setGuideOpen(false);
      setHintOpen(false);
      setShowCelebration(false);

      const lessonPromise = fetchLessonByIds(courseId, lessonId);
      const catalogPromise = fetchCatalog().catch(() => undefined);
      const progressMapPromise = loadActiveActorProgressMap(signedInAccountId).catch(() => ({}));
      const savedDraftsPromise = (
        signedInAccountId
          ? import("../storage/accountStore").then((mod) =>
              mod.loadAccountDrafts(signedInAccountId, courseId, lessonId),
            )
          : loadLessonDrafts(courseId, lessonId)
      ).catch((): Record<string, string> => ({}));
      const savedProgressPromise = (
        signedInAccountId
          ? import("../storage/accountStore").then((mod) =>
              mod.loadAccountLessonProgress(signedInAccountId, courseId, lessonId),
            )
          : loadLessonProgress(courseId, lessonId)
      ).catch(() => undefined);

      void lessonPromise
        .then((loadedLesson) => {
          if (cancelled) {
            return;
          }
          const defaultDrafts: Record<string, string> = {};
          for (const ex of loadedLesson.exercises) {
            defaultDrafts[ex.id] = defaultDraftFor(ex);
          }
          setLesson(loadedLesson);
          setDrafts(defaultDrafts);
          setCompletedIds([]);
          setActiveIndex(0);
          document.title = `${loadedLesson.title} | Cappyo`;
          setLoading(false);

          void Promise.all([
            catalogPromise,
            progressMapPromise,
            savedDraftsPromise,
            savedProgressPromise,
          ]).then(([loadedCatalog, loadedProgressMap, savedDrafts, savedProgress]) => {
            if (cancelled) {
              return;
            }
            if (loadedCatalog) {
              setCourse(loadedCatalog.courses.find((item) => item.id === courseId));
            }
            setCourseProgressMap(loadedProgressMap);
            setDrafts((prev) => {
              const merged = { ...prev };
              for (const ex of loadedLesson.exercises) {
                if (!dirtyExerciseIds.has(ex.id) && savedDrafts[ex.id] !== undefined) {
                  merged[ex.id] = savedDrafts[ex.id]!;
                }
              }
              return merged;
            });
            if (savedProgress) {
              setCompletedIds((prev) =>
                prev.length > 0 ? prev : savedProgress.completedExerciseIds,
              );
              if (dirtyExerciseIds.size === 0) {
                const safeIndex = Math.min(
                  Math.max(0, savedProgress.lastExerciseIndex),
                  Math.max(0, loadedLesson.exercises.length - 1),
                );
                setActiveIndex(safeIndex);
              }
            }
          });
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

  const canSubmit = createMemo(() => {
    const ex = activeExercise();
    if (!ex) {
      return false;
    }
    return activeDraft().trim().length > 0;
  });

  const isSplitStage = createMemo(() => {
    const currentLesson = lesson();
    const ex = activeExercise();
    if (!currentLesson || !ex || ex.type !== "code-writing") {
      return false;
    }
    return (
      currentLesson.runner.id === "dom" ||
      currentLesson.runner.id === "css-dom" ||
      currentLesson.runner.id === "sqljs"
    );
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

  const canRevealWorkedSolution = createMemo(() => {
    const ex = activeExercise();
    if (!ex || !ex.workedSolution) {
      return false;
    }
    return (
      (failedAttemptsByExercise()[ex.id] ?? 0) >= 1 ||
      activeFeedback() !== undefined ||
      completedIds().includes(ex.id)
    );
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
      void import("../auth/progressSync")
        .then((mod) =>
          mod.recordSignedInCompletion({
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
          }),
        )
        .then(() => {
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

  function clearFeedbackFor(exerciseId: string): void {
    setFeedbackByExercise((prev) => {
      if (!(exerciseId in prev)) {
        return prev;
      }
      const copy = { ...prev };
      delete copy[exerciseId];
      return copy;
    });
  }

  function selectStep(nextIndex: number): void {
    dirtyExerciseIds.add("__nav__");
    if (running()) {
      runner?.stop();
      setRunning(false);
    }
    setShowCelebration(false);
    setHintOpen(false);
    setActiveIndex(nextIndex);
    persistPosition(nextIndex, completedIds());
  }

  function updateDraft(exercise: PublicExercise, value: string): void {
    const currentLesson = lesson();
    dirtyExerciseIds.add(exercise.id);
    setDrafts((prev) => ({ ...prev, [exercise.id]: value }));

    const currentFb = feedbackByExercise()[exercise.id];
    if (currentFb) {
      clearFeedbackFor(exercise.id);
    }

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
    if (!answer.trim()) {
      return;
    }
    flushDraftNow(exercise, answer);

    if (exercise.gradingScope === "server-checkpoint") {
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
              headline: "Checkpoint verificado!",
              detail: xpDetail,
            },
          }));
          setComboCount((c) => c + 1);
          const nextCompleted = completedIds().includes(exercise.id)
            ? completedIds()
            : [...completedIds(), exercise.id];
          setCompletedIds(nextCompleted);
          notifyLearnerStatsChanged();
        } else {
          setMistakes((m) => m + 1);
          setComboCount(0);
          setHearts((h) => Math.max(1, h - 1));
          setFailedAttemptsByExercise((prev) => ({
            ...prev,
            [exercise.id]: (prev[exercise.id] ?? 0) + 1,
          }));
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

    const isExecutable = exercise.type === "code-completion" || exercise.type === "code-writing";
    if (isExecutable) {
      setRunning(true);
    }

    try {
      const [{ evaluatePracticeExercise }, { createPracticeRunner }] = await Promise.all([
        import("../lib/exerciseGrader"),
        import("../runners/createPracticeRunner"),
      ]);
      runner ??= createPracticeRunner(currentLesson.runner.id, {
        courseId: currentLesson.courseId,
        domHost,
        onStatusChange: setRunPhase,
      });
      const fixtures = isExecutable ? await loadFixturesForExercise(currentLesson, exercise) : {};
      const result = await evaluatePracticeExercise(exercise, answer, runner, fixtures);
      setFeedbackByExercise((prev) => ({
        ...prev,
        [exercise.id]: result,
      }));

      if (result.status === "correct") {
        setComboCount((c) => c + 1);
        const nextCompleted = completedIds().includes(exercise.id)
          ? completedIds()
          : [...completedIds(), exercise.id];
        setCompletedIds(nextCompleted);
        persistPosition(activeIndex(), nextCompleted);
      } else if (result.status === "incorrect" || result.status === "error") {
        setMistakes((m) => m + 1);
        setComboCount(0);
        setHearts((h) => Math.max(1, h - 1));
        setFailedAttemptsByExercise((prev) => ({
          ...prev,
          [exercise.id]: (prev[exercise.id] ?? 0) + 1,
        }));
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
    clearFeedbackFor(exercise.id);
  }

  function handleContinueAfterCorrect(): void {
    const currentLesson = lesson();
    if (!currentLesson) {
      return;
    }
    const nextRequired = currentLesson.exercises.findIndex(
      (ex, idx) =>
        idx > activeIndex() &&
        ex.gradingScope !== "server-checkpoint" &&
        !completedIds().includes(ex.id),
    );
    if (nextRequired >= 0) {
      selectStep(nextRequired);
      return;
    }
    if (lessonCompleted()) {
      setShowCelebration(true);
      return;
    }
    if (activeIndex() + 1 < currentLesson.exercises.length) {
      selectStep(activeIndex() + 1);
      return;
    }
    const firstIncompleteIndex = currentLesson.exercises.findIndex(
      (ex) => ex.gradingScope !== "server-checkpoint" && !completedIds().includes(ex.id),
    );
    if (firstIncompleteIndex >= 0) {
      selectStep(firstIncompleteIndex);
    }
  }

  function handleRetryAfterFeedback(): void {
    const ex = activeExercise();
    const fb = activeFeedback();
    if (!ex || !fb) {
      return;
    }
    clearFeedbackFor(ex.id);
    if (fb.status === "timeout" || fb.status === "aborted") {
      void handleVerify(ex);
    }
  }

  function selectMultipleChoiceByIndex(optionIndex: number): void {
    const ex = activeExercise();
    if (!ex || ex.type !== "multiple-choice") {
      return;
    }
    const option = ex.options[optionIndex];
    if (!option) {
      return;
    }
    updateDraft(ex, option.id);
  }

  const canUseChoiceShortcut = () => {
    const ex = activeExercise();
    return (
      !showCelebration() &&
      !guideOpen() &&
      ex !== undefined &&
      ex.type === "multiple-choice" &&
      activeFeedback()?.status !== "correct"
    );
  };

  useShortcut("1", () => selectMultipleChoiceByIndex(0), {
    when: canUseChoiceShortcut,
    description: "Selecionar alternativa 1",
  });
  useShortcut("2", () => selectMultipleChoiceByIndex(1), {
    when: canUseChoiceShortcut,
    description: "Selecionar alternativa 2",
  });
  useShortcut("3", () => selectMultipleChoiceByIndex(2), {
    when: canUseChoiceShortcut,
    description: "Selecionar alternativa 3",
  });
  useShortcut("4", () => selectMultipleChoiceByIndex(3), {
    when: canUseChoiceShortcut,
    description: "Selecionar alternativa 4",
  });

  useShortcut(
    "mod+enter",
    () => {
      const ex = activeExercise();
      if (ex && canSubmit() && !running()) {
        void handleVerify(ex);
      }
    },
    {
      when: () => !showCelebration() && !guideOpen() && canSubmit() && !running(),
      description: "Verificar ou executar resposta",
    },
  );

  useShortcut(
    "enter",
    () => {
      const fb = activeFeedback();
      if (!fb) {
        return;
      }
      if (fb.status === "correct") {
        handleContinueAfterCorrect();
      } else {
        handleRetryAfterFeedback();
      }
    },
    {
      when: () => {
        if (showCelebration() || guideOpen() || !activeFeedback()) {
          return false;
        }
        const tag = typeof document !== "undefined" ? document.activeElement?.tagName : undefined;
        return tag !== "BUTTON" && tag !== "A";
      },
      description: "Continuar após feedback",
    },
  );

  const modEnterHint = useShortcutHint("mod+enter");

  function exitHref(): string {
    const id = params.courseId;
    return id ? `/cursos/${id}` : "/";
  }

  function primaryCtaLabel(currentLesson: PublicLessonDocument, ex: PublicExercise): string {
    if (running()) {
      return runPhase() === "loading" ? runnerLoadingLabel(currentLesson.runner.id) : "Executando…";
    }
    return ex.type === "code-writing" || ex.type === "code-completion" ? "Executar" : "Verificar";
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
              class={`cappy-glossy-fill ${comboCount() >= 3 ? "is-combo" : ""}`}
              style={{
                width: `${String(progressPercentage())}%`,
              }}
            />
          </div>

          <Show when={comboCount() >= 3}>
            <span
              data-testid="lesson-combo-badge"
              class="inline-flex items-center gap-1 rounded-full border-2 border-(--cappy-warning-bright) bg-(--cappy-warning-light) px-2.5 py-0.5 text-xs font-black text-(--cappy-warning-ink)"
              title="Sequência de acertos"
            >
              <FlameIcon size={14} filled />
              {comboCount()}x
            </span>
          </Show>

          <span class="min-w-11 text-end text-sm font-extrabold text-(--ink-muted)">
            {completedPracticeCount()} / {requiredPracticeExercises().length}
          </span>

          <Show when={lesson()}>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={guideOpen() ? "true" : "false"}
              onClick={() => {
                setGuideMounted(true);
                setGuideOpen(true);
              }}
              class="inline-flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-(--border-subtle) bg-(--surface-card) px-3 py-1.5 text-xs font-extrabold tracking-wide text-(--cappy-info-ink) uppercase transition-colors hover:border-(--cappy-info-border) hover:bg-(--cappy-info-bg)"
            >
              <BookOpenIcon size={16} />
              <span>Guia</span>
            </button>
          </Show>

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

      <Show when={guideMounted() && lesson()}>
        <Loading fallback={null}>
          <LessonGuideDrawer
            open={guideOpen()}
            onOpenChange={setGuideOpen}
            title={lesson()!.title}
            objective={lesson()!.objective}
            explanationHtml={lesson()!.explanationHtml}
          />
        </Loading>
      </Show>

      <div class={`cappy-lesson-stage ${isSplitStage() && !showCelebration() ? "is-split" : ""}`}>
        <Show when={loading()}>
          <CappyLoading label="CARREGANDO LIÇÃO..." fullHeight />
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
            <Show
              when={!showCelebration()}
              fallback={
                <Loading fallback={<CappyLoading label="PREPARANDO RESUMO..." fullHeight />}>
                  <LessonCelebrationCard
                    title={loadedLesson().title}
                    courseId={loadedLesson().courseId}
                    totalActivities={requiredPracticeExercises().length}
                    accuracyPercentage={accuracyPercentage()}
                    xpEarned={completedPracticeCount() * XP_PER_EXERCISE}
                    correctCount={completedPracticeCount()}
                    mistakes={mistakes()}
                    nextLessonHref={adjacentLessons().next?.ref.href}
                    onReview={() => {
                      setShowCelebration(false);
                    }}
                  />
                </Loading>
              }
            >
              <header class="space-y-2.5">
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
                  <span class="rounded-full border-2 border-(--border-subtle) bg-(--surface-subtle) px-3 py-1 text-(--ink-muted)">
                    {completedPracticeCount()} de {requiredPracticeExercises().length} atividades
                    concluídas
                  </span>
                  <Show when={lessonCompleted()}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCelebration(true);
                      }}
                      class="rounded-full border-2 border-(--cappy-success-bright) bg-(--cappy-success-light) px-3 py-1 text-xs font-extrabold text-(--cappy-success-ink)"
                    >
                      Ver resumo
                    </button>
                  </Show>
                </div>

                <h1 id="conteudo-principal" tabindex="-1" class="page-title m-0">
                  {loadedLesson().title}
                </h1>
              </header>

              <Show when={unmetPrerequisites().length > 0}>
                <aside
                  aria-labelledby="prereq-heading"
                  data-testid="prerequisite-notice"
                  class="space-y-2 rounded-2xl border-2 border-(--status-warn-border) bg-(--status-warn-bg) p-4 text-sm text-(--status-warn-ink)"
                >
                  <h2 id="prereq-heading" class="m-0 text-base font-extrabold">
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
                            class="inline-flex min-h-10 items-center rounded-xl border-2 border-(--status-warn-border) bg-(--surface-card) px-3 py-1.5 font-extrabold text-(--ink-primary) no-underline hover:bg-(--surface-subtle)"
                          >
                            {prereq.title} ({prereq.moduleTitle})
                          </a>
                        </li>
                      )}
                    </For>
                  </ul>
                </aside>
              </Show>

              <ol
                aria-label="Atividades da lição"
                class="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-4"
              >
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
                          class={`flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl border-2 px-3 py-2 text-start text-xs font-extrabold transition-colors ${
                            isCurrent()
                              ? "border-(--cappy-info-border) bg-(--cappy-info-bg) text-(--cappy-info-ink)"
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
                              class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-(--cappy-success) text-(--cappy-success-cta-ink)"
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
                    return fb !== undefined && (fb.status === "incorrect" || fb.status === "error");
                  };

                  return (
                    <article class="min-w-0 space-y-5">
                      <header class="space-y-3">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <h2 class="m-0 text-xl font-black text-(--ink-primary) sm:text-2xl">
                            {exerciseInstruction(exercise())}
                          </h2>
                          <span class="rounded-full border-2 border-(--cappy-info-border) bg-(--cappy-info-bg) px-3 py-0.5 text-xs font-extrabold text-(--cappy-info-ink)">
                            Atividade {activeIndex() + 1} de {loadedLesson().exercises.length}
                          </span>
                        </div>

                        <div class="flex items-end gap-3">
                          <picture class="w-18 shrink-0 select-none sm:w-22">
                            <source srcset="/cappy/cappy-notebook.webp" type="image/webp" />
                            <img
                              src="/cappy/cappy-notebook.png"
                              alt=""
                              width="104"
                              height="95"
                              draggable={false}
                              decoding="async"
                              fetchpriority="high"
                              class="block h-auto w-full"
                            />
                          </picture>
                          <div class="cappy-balao mb-2">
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
                        <Match when={asMultipleChoice(exercise())}>
                          {(ex) => (
                            <div class="space-y-5">
                              <Show when={ex().highlightedCodeHtml}>
                                {(html) => <div class="code-snippet" innerHTML={html()} />}
                              </Show>

                              <RadioGroup
                                value={activeDraft() || null}
                                onValueChange={(nextValue) => {
                                  if (nextValue) {
                                    updateDraft(ex(), nextValue);
                                  }
                                }}
                                aria-label="Selecione uma alternativa"
                                class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
                              >
                                <For each={ex().options}>
                                  {(option, optionIndex) => {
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
                                      <Radio
                                        value={option.id}
                                        class={`cappy-mc-option ${optionStateClass()}`}
                                      >
                                        <span class="cappy-key-badge" aria-hidden="true">
                                          {optionIndex() + 1}
                                        </span>
                                        <span class="flex-1 text-base font-bold">
                                          {option.label}
                                        </span>
                                      </Radio>
                                    );
                                  }}
                                </For>
                              </RadioGroup>
                            </div>
                          )}
                        </Match>

                        <Match when={asTextCompletion(exercise())}>
                          {(ex) => {
                            const parts = () => ex().content.split("{{blank}}");
                            return (
                              <form
                                class="space-y-5"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void handleVerify(ex());
                                }}
                              >
                                <div class="space-y-4 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-5">
                                  <p class="m-0 flex flex-wrap items-center gap-2 text-lg font-bold leading-relaxed text-(--ink-primary)">
                                    <span>{parts()[0] ?? ""}</span>
                                    <span class="rounded-lg border-2 border-dashed border-(--cappy-info-border) bg-(--cappy-info-bg) px-3 py-0.5 font-mono text-base font-extrabold text-(--cappy-info-ink)">
                                      {activeDraft() || "_____"}
                                    </span>
                                    <span>{parts()[1] ?? ""}</span>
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
                                        updateDraft(ex(), event.currentTarget.value);
                                      }}
                                      class="cappy-blank-input w-full"
                                    />
                                  </div>
                                </div>
                              </form>
                            );
                          }}
                        </Match>

                        <Match when={asCodeCompletion(exercise())}>
                          {(ex) => (
                            <form
                              class="space-y-5"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void handleVerify(ex());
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
                                    {ex().language.toUpperCase()}
                                  </span>
                                </div>

                                <div innerHTML={ex().highlightedTemplateHtml} />

                                <div class="border-t-2 border-[#313244] bg-[#181825] p-4">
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
                                      updateDraft(ex(), event.currentTarget.value);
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
                                      Carregando prévia ao vivo…
                                    </div>
                                  }
                                >
                                  <HtmlPreviewFrame
                                    courseId={loadedLesson().courseId}
                                    mode={loadedLesson().runner.id === "css-dom" ? "css" : "html"}
                                    html={ex().code.replace("{{blank}}", activeDraft())}
                                    parseMode={ex().parseMode ?? "fragment"}
                                    cssFixture={ex().cssFixture}
                                    css={ex().code.replace("{{blank}}", activeDraft())}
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
                            </form>
                          )}
                        </Match>

                        <Match when={asCodeWriting(exercise())}>
                          {(ex) => {
                            const hasHtmlPreview = () =>
                              loadedLesson().runner.id === "dom" ||
                              loadedLesson().runner.id === "css-dom";
                            const isSqlWriting = () => loadedLesson().runner.id === "sqljs";

                            return (
                              <div
                                class={
                                  isSplitStage()
                                    ? "grid min-w-0 items-start gap-5 lg:grid-cols-2"
                                    : "min-w-0 space-y-5"
                                }
                              >
                                <div class="min-w-0 space-y-4">
                                  <Show when={ex().instructions.length > 0}>
                                    <div class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4">
                                      <p class="mb-2 text-xs font-extrabold tracking-wide text-(--cappy-violet-hover) uppercase">
                                        Requisitos
                                      </p>
                                      <ul class="m-0 list-disc space-y-1.5 ps-5 text-sm font-semibold text-(--ink-primary)">
                                        <For each={ex().instructions}>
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
                                      language={ex().language}
                                      onChange={(nextCode) => {
                                        updateDraft(ex(), nextCode);
                                      }}
                                      onRun={() => {
                                        if (canSubmit() && !running()) {
                                          void handleVerify(ex());
                                        }
                                      }}
                                      ariaLabel={`Editor de código para ${ex().title}`}
                                    />
                                  </Loading>
                                </div>

                                <Show when={hasHtmlPreview()}>
                                  <div class="min-w-0 space-y-4">
                                    <Loading
                                      fallback={
                                        <div
                                          role="status"
                                          class="rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm font-bold text-(--ink-muted)"
                                        >
                                          Carregando prévia ao vivo…
                                        </div>
                                      }
                                    >
                                      <HtmlPreviewFrame
                                        courseId={loadedLesson().courseId}
                                        mode={
                                          loadedLesson().runner.id === "css-dom" ? "css" : "html"
                                        }
                                        html={activeDraft()}
                                        parseMode={ex().parseMode ?? "fragment"}
                                        cssFixture={ex().cssFixture}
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
                                  </div>
                                </Show>

                                <Show when={isSqlWriting()}>
                                  <div class="min-w-0 space-y-4">
                                    <Show
                                      when={activeFeedback()?.table}
                                      fallback={
                                        <div class="rounded-2xl border-2 border-dashed border-(--border-subtle) bg-(--surface-subtle) p-6 text-center text-sm font-bold text-(--ink-muted)">
                                          Clique em <strong>Executar</strong> para visualizar a
                                          tabela retornada pela sua consulta.
                                        </div>
                                      }
                                    >
                                      {(tableResult) => (
                                        <Loading fallback={null}>
                                          <SqlResultTable
                                            id={`sql-table-${exercise().id}`}
                                            table={tableResult()}
                                          />
                                        </Loading>
                                      )}
                                    </Show>
                                  </div>
                                </Show>
                              </div>
                            );
                          }}
                        </Match>
                      </Switch>

                      <Show when={activeFeedback()}>
                        {(fb) => (
                          <Show
                            when={
                              (fb().table &&
                                !(
                                  exercise().type === "code-writing" &&
                                  loadedLesson().runner.id === "sqljs"
                                )) ||
                              (fb().caseResults?.length ?? 0) > 0 ||
                              (fb().output?.length ?? 0) > 0
                            }
                          >
                            <div class="space-y-3" data-testid="exercise-stage-results">
                              <Show
                                when={
                                  fb().table &&
                                  !(
                                    exercise().type === "code-writing" &&
                                    loadedLesson().runner.id === "sqljs"
                                  )
                                }
                              >
                                <Loading fallback={null}>
                                  <SqlResultTable
                                    id={`sql-table-${exercise().id}`}
                                    table={fb().table!}
                                  />
                                </Loading>
                              </Show>

                              <Show when={(fb().caseResults?.length ?? 0) > 0}>
                                <ul class="m-0 list-none space-y-2 p-0 text-xs">
                                  <For each={fb().caseResults}>
                                    {(tc) => (
                                      <li class="rounded-xl border-2 border-(--border-subtle) bg-(--surface-card) px-3.5 py-2.5 text-(--ink-primary)">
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
                                <div class="rounded-xl border-2 border-[#37464f] bg-[#1e1e2e] p-3.5 text-[#cdd6f4]">
                                  <p class="m-0 text-xs font-extrabold text-[#a6adc8]">
                                    Saída do console
                                  </p>
                                  <pre class="mt-1.5 mb-0 overflow-x-auto font-mono text-xs">
                                    {(fb().output ?? []).join("\n")}
                                  </pre>
                                </div>
                              </Show>
                            </div>
                          </Show>
                        )}
                      </Show>

                      <Show when={hintOpen() && exercise().hint}>
                        {(hintText) => (
                          <aside
                            role="note"
                            data-testid="exercise-hint-panel"
                            class="rounded-2xl border-2 border-(--cappy-info-border) bg-(--cappy-info-bg) p-4 text-sm font-bold text-(--cappy-info-ink)"
                          >
                            <p class="m-0 text-xs font-black tracking-wide uppercase">Dica</p>
                            <p class="mt-1 mb-0 font-semibold text-(--ink-primary)">{hintText()}</p>
                          </aside>
                        )}
                      </Show>

                      <Show when={canRevealWorkedSolution() && exercise().workedSolution}>
                        {(solution) => (
                          <Loading fallback={null}>
                            <LessonHintDisclosure title="Ver solução comentada">
                              <p class="m-0">{solution().explanation}</p>
                              <Show when={solution().answer}>
                                {(ans) => (
                                  <p class="m-0">
                                    Resposta esperada:{" "}
                                    <code class="rounded bg-(--cappy-info-bg) px-1.5 py-0.5 font-mono font-bold text-(--cappy-info-ink)">
                                      {ans()}
                                    </code>
                                  </p>
                                )}
                              </Show>
                              <Show when={solution().highlightedCodeHtml}>
                                {(html) => <div class="code-snippet" innerHTML={html()} />}
                              </Show>
                            </LessonHintDisclosure>
                          </Loading>
                        )}
                      </Show>
                    </article>
                  );
                }}
              </Show>
            </Show>
          )}
        </Show>
      </div>

      <Show
        when={
          lesson() && activeExercise() && !showCelebration()
            ? { lesson: lesson()!, exercise: activeExercise()! }
            : undefined
        }
      >
        {(dock) => {
          const feedbackId = () => `exercise-feedback-${dock().exercise.id}`;

          return (
            <footer
              data-testid="lesson-action-dock"
              class={`cappy-feedback-footer ${dockStateClass(activeFeedback()?.status)}`}
            >
              <div class="cappy-feedback-inner">
                <Show
                  when={activeFeedback()}
                  fallback={
                    <>
                      <div class="flex flex-wrap items-center gap-2.5">
                        <Show when={dock().exercise.type === "code-writing"}>
                          <button
                            type="button"
                            disabled={running()}
                            onClick={() => {
                              handleResetStarter(dock().exercise);
                            }}
                            class="btn-3d btn-3d-outline"
                          >
                            <RotateCcwIcon size={16} />
                            Resetar
                          </button>
                        </Show>
                        <Show when={dock().exercise.hint}>
                          <button
                            type="button"
                            aria-expanded={hintOpen() ? "true" : "false"}
                            onClick={() => {
                              setHintOpen((open) => !open);
                            }}
                            class="btn-3d btn-3d-outline"
                          >
                            Dica
                          </button>
                        </Show>
                        <Show when={running()}>
                          <button
                            type="button"
                            onClick={handleStopRun}
                            class="btn-3d btn-3d-warning"
                          >
                            Parar
                          </button>
                        </Show>
                      </div>

                      <div class="flex items-center justify-end">
                        <button
                          type="button"
                          disabled={!canSubmit() || running()}
                          aria-keyshortcuts={modEnterHint.ariaKeyshortcuts()}
                          onClick={() => {
                            void handleVerify(dock().exercise);
                          }}
                          class="btn-3d btn-3d-violet w-full sm:w-auto"
                        >
                          {primaryCtaLabel(dock().lesson, dock().exercise)}
                        </button>
                      </div>
                    </>
                  }
                >
                  {(feedback) => (
                    <>
                      <div
                        id={feedbackId()}
                        ref={(el) => {
                          feedbackRef = el;
                        }}
                        tabindex="-1"
                        role="status"
                        aria-live="polite"
                        data-testid="exercise-feedback"
                        class="flex min-w-0 flex-1 items-center gap-3.5"
                      >
                        <Loading
                          fallback={
                            <div class="hidden size-16 shrink-0 sm:block" aria-hidden="true" />
                          }
                        >
                          <Cappy
                            humor={feedback().status === "correct" ? "acertou" : "errou"}
                            tamanho={64}
                            class="hidden sm:flex"
                          />
                        </Loading>
                        <div class="min-w-0 flex-1 space-y-0.5">
                          <p class="m-0 text-base font-black sm:text-lg">{feedback().headline}</p>
                          <p class="m-0 text-sm font-semibold">{feedback().detail}</p>
                        </div>
                      </div>

                      <div class="flex shrink-0 items-center justify-end gap-2.5">
                        <Show
                          when={feedback().status === "correct"}
                          fallback={
                            <button
                              type="button"
                              onClick={handleRetryAfterFeedback}
                              class={`btn-3d w-full sm:w-auto ${
                                feedback().status === "timeout" || feedback().status === "aborted"
                                  ? "btn-3d-warning"
                                  : "btn-3d-danger"
                              }`}
                            >
                              Tentar de novo
                            </button>
                          }
                        >
                          <button
                            type="button"
                            onClick={handleContinueAfterCorrect}
                            class="btn-3d btn-3d-success w-full sm:w-auto"
                          >
                            Continuar
                          </button>
                        </Show>
                      </div>
                    </>
                  )}
                </Show>
              </div>
            </footer>
          );
        }}
      </Show>
    </div>
  );
}
