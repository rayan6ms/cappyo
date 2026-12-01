import type { PublicCatalogModule } from "@cappyo/content-build/types";
import { createEffect, createSignal, For, Show } from "solid-js";
import {
  formatLessonStatusLabel,
  formatLevelLabel,
  getModuleProgressStats,
  lessonProgressKey,
  type LessonProgressSummary,
} from "../lib/courseNavigation";
import { getModuleThemeTone } from "../lib/learnerStats";
import { CheckIcon, FlaskIcon, PlayIcon } from "./Icons";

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

export function ModuleJourneySection(props: ModuleJourneySectionProps) {
  let pathListRef: HTMLOListElement | undefined;
  const [segments, setSegments] = createSignal<PathSegment[]>([]);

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

        <Show when={props.courseId === "sql"}>
          <div class="flex items-start gap-2">
            <a
              href="/laboratorio"
              class="cappy-module-action"
              aria-label={`Testar ${props.module.title} no laboratório SQL`}
              title="Abrir Laboratório SQL"
            >
              <FlaskIcon size={20} />
            </a>
          </div>
        </Show>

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

                <a
                  href={`/cursos/${props.courseId}/licoes/${lesson.id}`}
                  data-node-status={status()}
                  aria-label={`${statusLabel()} — ${lesson.title}`}
                  class="cappy-node-circle"
                >
                  <Show
                    when={status() === "completed"}
                    fallback={<PlayIcon size={28} filled={status() === "current"} />}
                  >
                    <CheckIcon size={30} />
                  </Show>
                </a>

                <span class="cappy-node-title" aria-hidden="true">
                  {lesson.position}. {lesson.title}
                </span>
                <Show when={lesson.kind === "challenge"}>
                  <span class="rounded-full border border-(--soft-border) bg-(--soft-bg) px-2.5 py-0.5 text-[11px] font-extrabold text-(--soft-ink)">
                    Desafio
                  </span>
                </Show>
              </li>
            );
          }}
        </For>
      </ol>
    </section>
  );
}
