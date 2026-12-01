import { createSignal, Show } from "solid-js";

export function AboutPage() {
  const [checking, setChecking] = createSignal(false);
  const [apiStatus, setApiStatus] = createSignal<string | undefined>();

  async function handleCheckApi(): Promise<void> {
    if (checking()) {
      return;
    }
    setChecking(true);
    try {
      const { fetchApiHealth } = await import("../api/client");
      const outcome = await fetchApiHealth();
      if (outcome.ok) {
        setApiStatus(
          outcome.data.d1Ready
            ? `API ${outcome.data.service} (${outcome.data.apiVersion}) disponível com ${String(outcome.data.presentTables.length)} tabelas D1 prontas.`
            : `API ${outcome.data.service} respondeu, mas faltam tabelas de migração D1.`,
        );
      } else {
        setApiStatus(outcome.message);
      }
    } finally {
      setChecking(false);
    }
  }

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

      <section
        aria-labelledby="diagnostico-api-heading"
        class="space-y-3 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5"
      >
        <h2 id="diagnostico-api-heading" class="text-lg font-semibold">
          Diagnóstico opcional da API
        </h2>
        <p class="text-sm text-(--ink-muted)">
          Nenhuma requisição de API é feita ao abrir páginas de visitante. Clique abaixo apenas se
          quiser consultar o contrato tipado da API.
        </p>
        <div>
          <button
            type="button"
            disabled={checking()}
            onClick={() => {
              void handleCheckApi();
            }}
            class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-subtle) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) disabled:opacity-60"
          >
            {checking() ? "Verificando API…" : "Verificar conexão com a API"}
          </button>
        </div>
        <Show when={apiStatus()}>
          {(message) => (
            <p role="status" aria-live="polite" class="text-sm text-(--ink-muted)">
              {message()}
            </p>
          )}
        </Show>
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
