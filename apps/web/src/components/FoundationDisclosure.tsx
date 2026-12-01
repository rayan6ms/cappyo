import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/solid/collapsible";
import { createSignal } from "solid-js";

export function FoundationDisclosure() {
  const [open, setOpen] = createSignal(false);

  return (
    <Collapsible
      open={open()}
      onOpenChange={(next) => {
        setOpen(next);
      }}
      class="overflow-hidden rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card)"
    >
      <CollapsibleTrigger class="group flex min-h-12 w-full items-center justify-between gap-4 px-5 py-3.5 text-start text-base font-extrabold text-(--ink-primary) transition-colors hover:bg-(--surface-subtle) data-open:border-b-2 data-open:border-(--border-subtle)">
        <span>Como funciona a prática como visitante</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          class="size-5 shrink-0 text-(--cappy-violet) transition-transform duration-150 group-data-open:rotate-180 motion-reduce:transition-none"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div class="space-y-3 px-5 py-4 text-sm leading-relaxed text-(--ink-muted)">
          <p class="m-0">
            As lições rodam direto no navegador a partir de ativos estáticos, sem depender de login
            nem da API de contas.
          </p>
          <p class="m-0">
            Seus rascunhos, XP, sequência e progresso ficam salvos localmente em IndexedDB para você
            retomar de onde parou a qualquer momento.
          </p>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
