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
      class="rounded-xl border border-(--border-subtle) bg-(--surface-card)"
    >
      <CollapsibleTrigger class="group flex min-h-11 w-full items-center justify-between gap-4 rounded-xl px-4 py-3 text-start text-base font-semibold text-(--ink-primary) transition-colors hover:bg-(--surface-subtle) data-open:rounded-b-none data-open:border-b data-open:border-(--border-subtle)">
        <span>Como funciona a prática como visitante</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          class="size-5 shrink-0 transition-transform duration-150 group-data-open:rotate-180 motion-reduce:transition-none"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div class="space-y-3 px-4 py-3 text-(--ink-muted)">
          <p>
            As lições rodam direto no navegador a partir de ativos estáticos, sem depender de login
            nem da API de contas.
          </p>
          <p>
            Nas próximas fases, seus rascunhos e o progresso ficarão salvos localmente em IndexedDB
            para você retomar de onde parou.
          </p>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
