import { createEffect, createSignal, Show } from "solid-js";
import {
  fetchAuthProviders,
  getAuthState,
  hydrateSessionIfHinted,
  refreshSignedInSession,
  signInWithGoogle,
  signOutAccount,
  type AuthProviderAvailability,
} from "../auth/sessionStore";

export default function AccountPage() {
  const [providers, setProviders] = createSignal<AuthProviderAvailability | undefined>();
  const [busy, setBusy] = createSignal(false);

  createEffect(
    () => true,
    () => {
      let cancelled = false;
      void fetchAuthProviders().then((loaded) => {
        if (!cancelled) {
          setProviders(loaded);
        }
      });
      void hydrateSessionIfHinted();
      return () => {
        cancelled = true;
      };
    },
  );

  async function handleGoogleSignIn(): Promise<void> {
    if (busy()) {
      return;
    }
    setBusy(true);
    try {
      await signInWithGoogle();
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshToken(): Promise<void> {
    if (busy()) {
      return;
    }
    setBusy(true);
    try {
      await refreshSignedInSession();
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut(): Promise<void> {
    if (busy()) {
      return;
    }
    setBusy(true);
    try {
      await signOutAccount();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="space-y-6">
      <section class="space-y-3">
        <p class="text-sm font-semibold tracking-wide text-(--brand-accent) uppercase">
          Conta e sessão
        </p>
        <h1 id="conteudo-principal" tabindex="-1" class="page-title">
          Sua conta Cappyo
        </h1>
        <p class="text-(--ink-muted)">
          As lições funcionam normalmente como visitante sem login. Entre com Google quando quiser
          validar sua sessão para sincronizar progresso entre dispositivos.
        </p>
      </section>

      <Show when={getAuthState().errorMessage}>
        {(message) => (
          <p
            role="alert"
            class="rounded-xl border border-(--status-error-border) bg-(--status-error-bg) p-4 text-sm text-(--status-error-ink)"
          >
            {message()}
          </p>
        )}
      </Show>

      <Show
        when={getAuthState().status === "authenticated" ? getAuthState().user : undefined}
        fallback={
          <section
            aria-labelledby="entrar-heading"
            class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6"
          >
            <h2 id="entrar-heading" class="text-lg font-semibold">
              Modo visitante ativo
            </h2>
            <p class="text-sm text-(--ink-muted)">
              Seus rascunhos e conclusões continuam salvos localmente neste navegador. O token de
              API de conta fica apenas em memória por 5 minutos quando você faz login.
            </p>

            <Show
              when={providers()?.googleEnabled}
              fallback={
                <p role="status" class="text-sm text-(--ink-muted)">
                  {providers()
                    ? "Login com Google não está configurado neste ambiente local. As lições como visitante continuam totalmente disponíveis."
                    : "Verificando provedores de autenticação disponíveis…"}
                </p>
              }
            >
              <button
                type="button"
                disabled={busy()}
                onClick={() => {
                  void handleGoogleSignIn();
                }}
                class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) disabled:opacity-60"
              >
                {busy() ? "Redirecionando…" : "Entrar com Google"}
              </button>
            </Show>
          </section>
        }
      >
        {(user) => (
          <section
            aria-labelledby="sessao-ativa-heading"
            class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6"
          >
            <h2 id="sessao-ativa-heading" class="text-lg font-semibold">
              Sessão verificada
            </h2>
            <dl class="grid gap-2 text-sm">
              <div>
                <dt class="font-semibold text-(--ink-muted)">Nome</dt>
                <dd>{user().name ?? "Aprendiz Cappyo"}</dd>
              </div>
              <div>
                <dt class="font-semibold text-(--ink-muted)">E-mail</dt>
                <dd>{user().email ?? "Não informado"}</dd>
              </div>
              <div>
                <dt class="font-semibold text-(--ink-muted)">ID verificado pela API Rust</dt>
                <dd class="font-mono text-xs">{user().userId}</dd>
              </div>
              <Show when={getAuthState().tokenExpiresAt}>
                {(expiresAt) => (
                  <div>
                    <dt class="font-semibold text-(--ink-muted)">
                      Expiração do token de API em memória
                    </dt>
                    <dd class="font-mono text-xs">{expiresAt()}</dd>
                  </div>
                )}
              </Show>
            </dl>

            <div class="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy()}
                onClick={() => {
                  void handleRefreshToken();
                }}
                class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-subtle) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) disabled:opacity-60"
              >
                Renovar token da API
              </button>
              <button
                type="button"
                disabled={busy()}
                onClick={() => {
                  void handleSignOut();
                }}
                class="inline-flex min-h-11 items-center rounded-lg border border-(--status-error-border) bg-(--status-error-bg) px-4 py-2.5 text-sm font-semibold text-(--status-error-ink) disabled:opacity-60"
              >
                Sair
              </button>
            </div>
          </section>
        )}
      </Show>

      <div>
        <a
          href="/"
          class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-card) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) no-underline"
        >
          Voltar para os cursos
        </a>
      </div>
    </div>
  );
}
