export function AboutPage() {
  return (
    <div class="space-y-6">
      <section class="space-y-4">
        <p class="text-sm font-semibold tracking-wide text-(--brand-accent) uppercase">
          Rota direta
        </p>
        <h1 id="conteudo-principal" tabindex="-1" class="page-title">
          Sobre o Cappyo
        </h1>
        <p class="text-(--ink-muted)">
          Esta rota valida o carregamento direto no Workers Static Assets com fallback de SPA e
          navegação tipada no Solid Router 2.
        </p>
      </section>

      <section aria-labelledby="principios-heading" class="space-y-3">
        <h2 id="principios-heading" class="text-xl font-semibold">
          Princípios desta base
        </h2>
        <ul class="list-disc space-y-2 ps-5 text-(--ink-muted)">
          <li>Entrega estática com custo zero no plano gratuito da Cloudflare.</li>
          <li>
            Controles nativos para entradas simples e Vercel UI SDK para interações compostas
            acessíveis.
          </li>
          <li>Lições de visitante independentes da disponibilidade da API de contas.</li>
        </ul>
      </section>

      <div>
        <a
          href="/"
          class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-card) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) no-underline"
        >
          Voltar para o início
        </a>
      </div>
    </div>
  );
}
