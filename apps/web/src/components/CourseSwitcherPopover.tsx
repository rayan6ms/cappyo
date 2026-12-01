import type { PublicCatalog } from "@cappyo/content-build/types";
import {
  Popover,
  PopoverArrow,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
} from "@ui-sdk/solid/popover";
import { createEffect, createSignal, For, Show } from "solid-js";
import { fetchCatalog } from "../lib/contentClient";
import { getCourseProgressStats, type LessonProgressSummary } from "../lib/courseNavigation";
import { getCourseThemeTone } from "../lib/learnerStats";

interface CourseSwitcherPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: HTMLElement | undefined;
  activeCourseId: string | undefined;
  progressMap: Record<string, LessonProgressSummary>;
}

const COURSE_SHORT_CODES: Record<string, string> = {
  sql: "SQL",
  javascript: "JS",
  html: "HTML",
  css: "CSS",
  python: "PY",
};

function shortCodeFor(courseId: string): string {
  return COURSE_SHORT_CODES[courseId] ?? courseId.slice(0, 3).toUpperCase();
}

export default function CourseSwitcherPopover(props: CourseSwitcherPopoverProps) {
  const [catalog, setCatalog] = createSignal<PublicCatalog | undefined>();

  createEffect(
    () => props.open && !catalog(),
    (shouldFetch) => {
      if (!shouldFetch) {
        return undefined;
      }
      let cancelled = false;
      void fetchCatalog()
        .then((loaded) => {
          if (!cancelled) {
            setCatalog(loaded);
          }
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    },
  );

  return (
    <Popover
      open={props.open}
      onOpenChange={(next) => {
        props.onOpenChange(next);
      }}
      presentation="auto"
    >
      <PopoverContent
        anchor={props.anchor ?? null}
        side="bottom"
        align="start"
        sideOffset={10}
        finalFocus={props.anchor ?? "trigger"}
        data-testid="course-switcher-popover"
        class="cappy-popover-panel space-y-3"
      >
        <PopoverArrow class="cappy-popover-arrow" />
        <div class="space-y-0.5">
          <PopoverTitle class="m-0 text-sm font-black tracking-wide text-(--ink-primary) uppercase">
            Trocar trilha
          </PopoverTitle>
          <PopoverDescription class="m-0 text-xs font-semibold text-(--ink-muted)">
            Escolha um curso para abrir o mapa de lições.
          </PopoverDescription>
        </div>

        <Show
          when={catalog()}
          fallback={
            <p role="status" class="m-0 py-3 text-center text-xs font-bold text-(--ink-muted)">
              Carregando trilhas…
            </p>
          }
        >
          {(loaded) => (
            <ul class="m-0 flex list-none flex-col gap-2 p-0">
              <For each={loaded().courses}>
                {(course, index) => {
                  const tone = () => getCourseThemeTone(course.id, index());
                  const stats = () => getCourseProgressStats(course, props.progressMap);
                  const isActive = () => props.activeCourseId === course.id;
                  const pct = () =>
                    stats().totalLessons > 0
                      ? Math.round((stats().completedLessons / stats().totalLessons) * 100)
                      : 0;

                  return (
                    <li class={`theme-${tone()}`}>
                      <a
                        href={`/cursos/${course.id}`}
                        aria-current={isActive() ? "page" : undefined}
                        onClick={() => {
                          props.onOpenChange(false);
                        }}
                        class={`flex min-h-12 items-center gap-3 rounded-2xl border-2 px-3 py-2 text-start no-underline transition-colors ${
                          isActive()
                            ? "border-(--cappy-info-border) bg-(--cappy-info-bg)"
                            : "border-(--border-subtle) bg-(--surface-card) hover:bg-(--surface-subtle)"
                        }`}
                      >
                        <span class="cappy-course-dot shrink-0" aria-hidden="true">
                          {shortCodeFor(course.id)}
                        </span>
                        <div class="min-w-0 flex-1 space-y-1">
                          <div class="flex items-baseline justify-between gap-2">
                            <span class="truncate text-sm font-extrabold text-(--ink-primary)">
                              {course.title}
                            </span>
                            <span class="shrink-0 text-[11px] font-extrabold text-(--ink-muted)">
                              {stats().completedLessons}/{stats().totalLessons}
                            </span>
                          </div>
                          <div
                            class="h-2 overflow-hidden rounded-full bg-(--border-subtle)"
                            aria-hidden="true"
                          >
                            <span
                              class="block h-full rounded-full"
                              style={{
                                width: `${String(pct())}%`,
                                background: "var(--face)",
                              }}
                            />
                          </div>
                        </div>
                      </a>
                    </li>
                  );
                }}
              </For>
            </ul>
          )}
        </Show>
      </PopoverContent>
    </Popover>
  );
}
