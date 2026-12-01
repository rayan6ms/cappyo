import { FoundationDisclosure } from "../components/FoundationDisclosure";

export function HomePage() {
  return (
    <div class="space-y-8">
      <section class="space-y-4">
        <p class="text-sm font-semibold tracking-wide text-(--brand-accent) uppercase">
          Fundação verificada
        </p>
        <h1 id="conteudo-principal" tabindex="-1" class="page-title">
          Aprenda programação em lições curtas com feedback imediato
        </h1>
        <p class="text-(--ink-muted)">
          O Cappyo está sendo reconstruído para oferecer prática rápida em JavaScript e SQL
          diretamente no navegador, com funcionamento garantido mesmo quando os serviços de conta
          estiverem indisponíveis.
        </p>
        <div class="flex flex-wrap gap-3 pt-1">
          <a
            href="/sobre"
            class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
          >
            Ver detalhes da arquitetura
          </a>
        </div>
      </section>

      <section aria-labelledby="trilhas-heading" class="space-y-4">
        <h2 id="trilhas-heading" class="text-xl font-semibold">
          Próximas etapas do curso
        </h2>
        <ul class="grid gap-4 sm:grid-cols-2">
          <li class="rounded-xl border border-(--border-subtle) bg-(--surface-card) p-4">
            <h3 class="text-base font-semibold">JavaScript</h3>
            <p class="mt-1 text-sm text-(--ink-muted)">
              Primeira lição com execução isolada em Web Worker na Fase 3.
            </p>
          </li>
          <li class="rounded-xl border border-(--border-subtle) bg-(--surface-card) p-4">
            <h3 class="text-base font-semibold">SQL</h3>
            <p class="mt-1 text-sm text-(--ink-muted)">
              Consultas práticas em SQLite no navegador com bancos reiniciáveis na Fase 4.
            </p>
          </li>
        </ul>
      </section>

      <section aria-labelledby="visitante-heading" class="space-y-3">
        <h2 id="visitante-heading" class="text-xl font-semibold">
          Prática sem barreiras
        </h2>
        <FoundationDisclosure />
      </section>
    </div>
  );
}
