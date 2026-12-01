import type { PublicCatalogLesson, PublicCatalogModule } from "@cappyo/content-build/types";
import {
  createPopoverController,
  Popover,
  PopoverArrow,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js";
import {
  formatLessonStatusLabel,
  formatLevelLabel,
  getModuleProgressStats,
  lessonProgressKey,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import { getModuleThemeTone, XP_PER_EXERCISE } from "../lib/learnerStats";
import {
  BookOpenIcon,
  CheckIcon,
  FlaskIcon,
  PlayIcon,
  ShieldCheckIcon,
  TrophyIcon,
  ZapIcon,
} from "./Icons";

interface ModuleJourneySectionProps {
  courseId: string;
  module: PublicCatalogModule;
  moduleIndex: number;
  firstLessonIndex: number;
  currentLessonId?: string | undefined;
  progressMap: Record<string, LessonProgressSummary>;
}

const OFFSETS = [0, 56, 84, 56, 0, -56, -84, -56] as const;

interface PathSegment {
  d: string;
  done: boolean;
}

function lessonKindBadge(kind: PublicCatalogLesson["kind"], position: number): string {
  if (kind === "challenge") {
    return "Desafio do módulo";
  }
  if (kind === "checkpoint") {
    return "Checkpoint verificado";
  }
  return `Lição ${String(position)}`;
}

export function ModuleJourneySection(props: ModuleJourneySectionProps) {
  let pathListRef: HTMLOListElement | undefined;
  const [segments, setSegments] = createSignal<PathSegment[]>([]);
  const nodePopover = createPopoverController<PublicCatalogLesson>();

  const tone = () => getModuleThemeTone(props.moduleIndex);
  const modStats = () => getModuleProgressStats(props.courseId, props.module, props.progressMap);
  const isModuleComplete = () =>
    modStats().totalLessons > 0 && modStats().completedLessons === modStats().totalLessons;

  function lessonStatus(
    lessonId: string,
    exerciseCount: number,
  ): "completed" | "current" | "upcoming" {
    const progress = props.progressMap[lessonProgressKey(props.courseId, lessonId)];
    if (progress && exerciseCount > 0 && progress.completedExerciseIds.length >= exerciseCount) {
      return "completed";
    }
    if (lessonId === props.currentLessonId) {
      return "current";
    }
    return "upcoming";
  }

  function lessonCtaLabel(lesson: PublicCatalogLesson): string {
    const progress = props.progressMap[lessonProgressKey(props.courseId, lesson.id)];
    const completed = progress?.completedExerciseIds.length ?? 0;
    if (lesson.exerciseCount > 0 && completed >= lesson.exerciseCount) {
      return "Revisar";
    }
    if (completed > 0) {
      return "Continuar";
    }
    return "Começar";
  }

  createEffect(
    () =>
      props.module.lessons.map((lesson) => lessonStatus(lesson.id, lesson.exerciseCount)).join(","),
    () => {
      const list = pathListRef;
      if (!list || typeof window === "undefined") {
        return undefined;
      }

      const measure = () => {
        const base = list.getBoundingClientRect();
        const nodes = Array.from(list.querySelectorAll<HTMLElement>("[data-node-status]"));
        const points = nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return {
            x: rect.left + rect.width / 2 - base.left,
            y: rect.top + rect.height / 2 - base.top,
            done: node.dataset.nodeStatus === "completed",
          };
        });

        const nextSegments: PathSegment[] = [];
        for (let i = 1; i < points.length; i++) {
          const start = points[i - 1];
          const end = points[i];
          if (!start || !end) {
            continue;
          }
          const midY = (start.y + end.y) / 2;
          nextSegments.push({
            d: `M ${String(start.x)} ${String(start.y)} C ${String(start.x)} ${String(midY)}, ${String(end.x)} ${String(midY)}, ${String(end.x)} ${String(end.y)}`,
            done: start.done && end.done,
          });
        }
        setSegments(nextSegments);
      };

      measure();
      if (typeof ResizeObserver === "undefined") {
        return undefined;
      }
      const observer = new ResizeObserver(measure);
      observer.observe(list);
      return () => {
        observer.disconnect();
      };
    },
  );

  return (
    <section
      id={`mod-${props.module.id}`}
      aria-labelledby={`module-heading-${props.module.id}`}
      data-testid={`module-section-${props.module.id}`}
      class={`flex flex-col gap-5 scroll-mt-24 theme-${tone()} ${isModuleComplete() ? "cappy-module-complete" : ""}`}
    >
      <header class="cappy-module-banner">
        <div class="min-w-0">
          <p class="m-0 text-sm font-bold text-white">
            Módulo {props.moduleIndex + 1} · {formatLevelLabel(props.module.level)}
          </p>
          <h2
            id={`module-heading-${props.module.id}`}
            class="mt-0.5 text-xl font-extrabold leading-tight"
          >
            {props.module.title}
          </h2>
          <p class="mt-1 text-sm leading-snug text-white">{props.module.description}</p>
        </div>

        <div class="flex items-start gap-2">
          <Show
            when={props.courseId === "sql"}
            fallback={
              <Popover presentation="auto">
                <PopoverTrigger
                  class="cappy-module-action"
                  aria-label={`Guia — lições de ${props.module.title}`}
                  title="Ver lições do módulo"
                >
                  <BookOpenIcon size={18} />
                  <span class="hidden sm:inline">Guia</span>
                </PopoverTrigger>
                <PopoverContent
                  side="bottom"
                  align="end"
                  sideOffset={10}
                  class="cappy-popover-panel space-y-3"
                >
                  <PopoverArrow class="cappy-popover-arrow" />
                  <div class="space-y-0.5">
                    <PopoverTitle class="m-0 text-base font-black text-(--ink-primary)">
                      {props.module.title}
                    </PopoverTitle>
                    <PopoverDescription class="m-0 text-xs font-semibold text-(--ink-muted)">
                      {props.module.description}
                    </PopoverDescription>
                  </div>
                  <ol class="m-0 flex list-none flex-col gap-1.5 p-0">
                    <For each={props.module.lessons}>
                      {(lesson) => {
                        const status = () => lessonStatus(lesson.id, lesson.exerciseCount);
                        return (
                          <li>
                            <a
                              href={`/cursos/${props.courseId}/licoes/${lesson.id}`}
                              class="flex min-h-11 items-center justify-between gap-2 rounded-xl border-2 border-(--border-subtle) bg-(--surface-subtle) px-3 py-1.5 text-xs font-extrabold text-(--ink-primary) no-underline hover:border-(--cappy-info-border) hover:bg-(--cappy-info-bg)"
                            >
                              <span class="truncate">
                                {lesson.position}. {lesson.title}
                              </span>
                              <Show when={status() === "completed"}>
                                <span
                                  class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-(--cappy-success) text-(--cappy-success-cta-ink)"
                                  aria-label="Concluída"
                                >
                                  <CheckIcon size={12} />
                                </span>
                              </Show>
                            </a>
                          </li>
                        );
                      }}
                    </For>
                  </ol>
                </PopoverContent>
              </Popover>
            }
          >
            <a
              href="/laboratorio"
              class="cappy-module-action"
              aria-label={`Lab SQL — testar ${props.module.title}`}
              title="Abrir Laboratório SQL"
            >
              <FlaskIcon size={18} />
              <span class="hidden sm:inline">Lab</span>
            </a>
          </Show>
        </div>

        <p class="col-span-full mt-1.5 text-xs font-extrabold text-white">
          {modStats().completedLessons} de {modStats().totalLessons}{" "}
          {modStats().totalLessons === 1 ? "lição concluída" : "lições concluídas"}
        </p>
      </header>

      <ol
        ref={(el) => {
          pathListRef = el;
        }}
        class="cappy-path-list"
      >
        <svg class="cappy-path-svg" aria-hidden="true" width="100%" height="100%">
          <For each={segments()}>
            {(segment) => (
              <path
                d={segment.d}
                class={segment.done ? "cappy-path-segment-done" : "cappy-path-segment"}
              />
            )}
          </For>
        </svg>

        <For each={props.module.lessons}>
          {(lesson, lessonIndex) => {
            const progress = () => props.progressMap[lessonProgressKey(props.courseId, lesson.id)];
            const status = () => lessonStatus(lesson.id, lesson.exerciseCount);
            const statusLabel = () => formatLessonStatusLabel(lesson, progress());
            const offset = () =>
              OFFSETS[(props.firstLessonIndex + lessonIndex()) % OFFSETS.length] ?? 0;

            return (
              <li
                class={`cappy-node-item ${
                  isModuleComplete()
                    ? "cappy-node-golden"
                    : status() === "current"
                      ? "cappy-node-current"
                      : status() === "upcoming"
                        ? "cappy-node-upcoming"
                        : ""
                }`}
                style={{ "--offset": `${String(offset())}px` }}
              >
                <Show when={status() === "current"}>
                  <span class="cappy-node-bubble" aria-hidden="true">
                    {progress()?.completedExerciseIds.length ? "Continuar" : "Começar"}
                  </span>
                </Show>

                <PopoverTrigger
                  controller={nodePopover}
                  payload={lesson}
                  data-node-status={status()}
                  data-node-kind={lesson.kind}
                  data-lesson-id={lesson.id}
                  aria-label={`${statusLabel()} — ${lesson.title}`}
                  class="cappy-node-circle"
                >
                  <Switch
                    fallback={
                      <Show
                        when={status() === "completed"}
                        fallback={<PlayIcon size={26} filled={status() === "current"} />}
                      >
                        <CheckIcon size={28} />
                      </Show>
                    }
                  >
                    <Match when={lesson.kind === "challenge"}>
                      <TrophyIcon size={26} filled={status() === "completed"} />
                    </Match>
                    <Match when={lesson.kind === "checkpoint"}>
                      <ShieldCheckIcon size={26} />
                    </Match>
                  </Switch>
                </PopoverTrigger>
              </li>
            );
          }}
        </For>
      </ol>

      <Popover controller={nodePopover} presentation="auto">
        <PopoverContent<PublicCatalogLesson>
          side="bottom"
          align="center"
          sideOffset={14}
          finalFocus="trigger"
          data-testid="path-node-popover"
          class={`cappy-popover-panel cappy-popover-branded space-y-3 theme-${isModuleComplete() ? "golden" : tone()}`}
        >
          {(state) => {
            const selected = () => state.payload;
            return (
              <Show when={selected()}>
                {(lesson) => {
                  const progress = () =>
                    props.progressMap[lessonProgressKey(props.courseId, lesson().id)];
                  return (
                    <>
                      <PopoverArrow class="cappy-popover-arrow" />
                      <div class="flex items-center justify-between gap-2 text-xs font-extrabold tracking-wide text-white uppercase">
                        <span>{lessonKindBadge(lesson().kind, lesson().position)}</span>
                        <span>{formatLessonStatusLabel(lesson(), progress())}</span>
                      </div>
                      <PopoverTitle class="m-0 text-lg font-black leading-tight text-white">
                        {lesson().title}
                      </PopoverTitle>
                      <PopoverDescription class="m-0 text-sm font-semibold leading-snug text-white">
                        {lesson().objective}
                      </PopoverDescription>
                      <div class="flex flex-wrap items-center gap-2 text-xs font-extrabold text-white">
                        <span class="rounded-full bg-black/25 px-2.5 py-0.5">
                          {lesson().exerciseCount}{" "}
                          {lesson().exerciseCount === 1 ? "atividade" : "atividades"}
                        </span>
                        <span class="inline-flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-0.5">
                          <ZapIcon size={13} filled />+{lesson().exerciseCount * XP_PER_EXERCISE} XP
                        </span>
                      </div>
                      <a
                        href={`/cursos/${props.courseId}/licoes/${lesson().id}`}
                        data-testid="path-node-cta"
                        class="btn-3d btn-3d-inverted w-full"
                      >
                        {lessonCtaLabel(lesson())}
                      </a>
                    </>
                  );
                }}
              </Show>
            );
          }}
        </PopoverContent>
      </Popover>
    </section>
  );
}
