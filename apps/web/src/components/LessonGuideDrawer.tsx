import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { BookOpenIcon, XIcon } from "./Icons";

interface LessonGuideDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  objective: string;
  explanationHtml: string;
}

export default function LessonGuideDrawer(props: LessonGuideDrawerProps) {
  return (
    <Drawer
      side="end"
      open={props.open}
      onOpenChange={(next) => {
        props.onOpenChange(next);
      }}
    >
      <DrawerBackdrop class="cappy-drawer-backdrop" />
      <DrawerContent class="cappy-drawer-content">
        <div class="cappy-drawer-header">
          <div class="min-w-0">
            <DrawerTitle class="m-0 flex items-center gap-2 text-lg font-black text-(--ink-primary)">
              <BookOpenIcon size={20} class="shrink-0 text-(--cappy-violet)" />
              <span>Guia da lição</span>
            </DrawerTitle>
            <DrawerDescription class="mt-0.5 mb-0 text-xs font-bold text-(--ink-muted)">
              {props.title}
            </DrawerDescription>
          </div>
          <DrawerClose
            aria-label="Fechar guia"
            class="grid size-11 shrink-0 place-items-center rounded-xl border-2 border-(--border-subtle) bg-(--surface-card) text-(--ink-muted) hover:bg-(--surface-subtle) hover:text-(--ink-primary)"
          >
            <XIcon size={20} />
          </DrawerClose>
        </div>

        <div class="cappy-drawer-body space-y-5">
          <p class="m-0 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-subtle) p-4 text-sm font-bold text-(--ink-primary)">
            {props.objective}
          </p>
          <div class="lesson-prose" innerHTML={props.explanationHtml} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
