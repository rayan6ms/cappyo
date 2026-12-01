export function NotFoundPage() {
  return (
    <section class="space-y-4">
      <h1 id="conteudo-principal" tabindex="-1" class="page-title">
        Página não encontrada
      </h1>
      <p class="text-(--ink-muted)">
        O endereço informado não corresponde a uma rota disponível nesta fase do Cappyo.
      </p>
      <div>
        <a
          href="/"
          class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) no-underline"
        >
          Ir para o início
        </a>
      </div>
    </section>
  );
}
