import type { JSX } from "@solidjs/web";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/solid/collapsible";
import { createSignal } from "solid-js";

interface LessonHintDisclosureProps {
  title: string;
  children: JSX.Element;
}

export function LessonHintDisclosure(props: LessonHintDisclosureProps) {
  const [open, setOpen] = createSignal(false);

  return (
    <Collapsible
      open={open()}
      onOpenChange={(next) => {
        setOpen(next);
      }}
      class="overflow-hidden rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card)"
    >
      <CollapsibleTrigger class="group flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-sm font-extrabold text-(--ink-primary) transition-colors hover:bg-(--surface-subtle) data-open:border-b-2 data-open:border-(--border-subtle)">
        <span>{props.title}</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          class="size-4 shrink-0 text-(--cappy-violet) transition-transform duration-150 group-data-open:rotate-180 motion-reduce:transition-none"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div class="space-y-3 px-4 py-3.5 text-sm leading-relaxed text-(--ink-primary)">
          {props.children}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
