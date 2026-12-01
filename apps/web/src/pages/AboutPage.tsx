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
    <div class="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 py-8 sm:py-10">
      <header class="flex items-center gap-4">
        <picture class="w-20 shrink-0 select-none">
          <source srcset="/cappy/cappy-formado.webp" type="image/webp" />
          <img
            src="/cappy/cappy-formado.png"
            alt=""
            width="84"
            height="107"
            draggable={false}
            decoding="async"
            class="block h-auto w-full"
          />
        </picture>
        <div>
          <h1 id="conteudo-principal" tabindex="-1" class="page-title">
            Sobre o Cappyo
          </h1>
          <p class="mt-1 mb-0 text-base font-semibold text-(--ink-muted)">
            Plataforma aberta de ensino de programação em português brasileiro com lições curtas,
            feedback imediato e prática direta no navegador.
          </p>
        </div>
      </header>

      <section aria-labelledby="principios-heading" class="cappy-card space-y-3">
        <h2 id="principios-heading" class="m-0 text-xl font-black text-(--ink-primary)">
          Princípios desta base
        </h2>
        <ul class="m-0 list-disc space-y-2 ps-5 text-sm font-semibold text-(--ink-muted)">
          <li>Entrega estática com custo zero no plano gratuito da Cloudflare.</li>
          <li>
            Execução segura no navegador para SQL, JavaScript, HTML, CSS e Python, sem precisar
            instalar nada.
          </li>
          <li>Lições de visitante independentes da disponibilidade da API de contas.</li>
        </ul>
      </section>

      <section aria-labelledby="diagnostico-api-heading" class="cappy-card space-y-3">
        <h2 id="diagnostico-api-heading" class="m-0 text-lg font-black text-(--ink-primary)">
          Diagnóstico opcional da API
        </h2>
        <p class="m-0 text-sm font-semibold text-(--ink-muted)">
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
            class="btn-3d btn-3d-outline"
          >
            {checking() ? "Verificando API…" : "Verificar conexão com a API"}
          </button>
        </div>
        <Show when={apiStatus()}>
          {(message) => (
            <p role="status" aria-live="polite" class="m-0 text-sm font-bold text-(--ink-primary)">
              {message()}
            </p>
          )}
        </Show>
      </section>

      <div>
        <a href="/" class="btn-3d btn-3d-violet">
          Voltar para o início
        </a>
      </div>
    </div>
  );
}
