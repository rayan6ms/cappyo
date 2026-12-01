import { createSignal, Show } from "solid-js";
import { LessonHintDisclosure } from "../components/LessonHintDisclosure";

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
            ? `Serviço ${outcome.data.service} (${outcome.data.apiVersion}) disponível com ${String(outcome.data.presentTables.length)} tabelas prontas.`
            : `Serviço ${outcome.data.service} respondeu, mas faltam migrações do banco.`,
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
            Plataforma aberta e gratuita de programação em português brasileiro, feita para aprender
            praticando direto no navegador.
          </p>
        </div>
      </header>

      <section aria-labelledby="principios-heading" class="cappy-card space-y-3">
        <h2 id="principios-heading" class="m-0 text-xl font-black text-(--ink-primary)">
          Feito para aprender sem atrito
        </h2>
        <ul class="m-0 list-disc space-y-2 ps-5 text-sm font-semibold text-(--ink-muted)">
          <li>Código aberto sob licença MIT — gratuito para estudantes, professores e escolas.</li>
          <li>
            SQL, JavaScript, HTML, CSS e Python rodando direto no seu navegador, sem instalar nada.
          </li>
          <li>
            Comece na hora como visitante: seu progresso fica salvo neste navegador sem exigir
            cadastro.
          </li>
        </ul>
      </section>

      <LessonHintDisclosure title="Status técnico (opcional)">
        <p class="m-0 text-sm font-semibold text-(--ink-muted)">
          Use esta verificação apenas se quiser testar a disponibilidade do serviço opcional de
          contas.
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
            {checking() ? "Verificando…" : "Testar conexão"}
          </button>
        </div>
        <Show when={apiStatus()}>
          {(message) => (
            <p role="status" aria-live="polite" class="m-0 text-sm font-bold text-(--ink-primary)">
              {message()}
            </p>
          )}
        </Show>
      </LessonHintDisclosure>

      <div>
        <a href="/" class="btn-3d btn-3d-violet">
          Começar
        </a>
      </div>
    </div>
  );
}
