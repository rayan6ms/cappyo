import { createEffect, createSignal, For, Show } from "solid-js";
import {
  getAccountSyncState,
  importGuestProgressIntoAccount,
  replayAccountSaveQueue,
} from "../auth/progressSync";
import {
  deleteSignedInAccount,
  fetchAuthProviders,
  getAuthState,
  getInMemoryApiToken,
  hydrateSessionIfHinted,
  refreshSignedInSession,
  signInWithGoogle,
  signOutAccount,
  type AuthProviderAvailability,
} from "../auth/sessionStore";
import { loadAllLessonProgress } from "../storage/guestStore";

function syncedLessonsList() {
  return Object.values(getAccountSyncState().lessons);
}

export default function AccountPage() {
  const [providers, setProviders] = createSignal<AuthProviderAvailability | undefined>();
  const [guestLessonCount, setGuestLessonCount] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [actionMessage, setActionMessage] = createSignal<string | undefined>();
  const [confirmDelete, setConfirmDelete] = createSignal(false);

  createEffect(
    () => true,
    () => {
      let cancelled = false;
      void fetchAuthProviders().then((loaded) => {
        if (!cancelled) {
          setProviders(loaded);
        }
      });
      void loadAllLessonProgress().then((guestMap) => {
        if (!cancelled) {
          const count = Object.values(guestMap).filter(
            (item) => item.completedExerciseIds.length > 0,
          ).length;
          setGuestLessonCount(count);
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
    setActionMessage(undefined);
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
    setActionMessage(undefined);
    try {
      await refreshSignedInSession();
    } finally {
      setBusy(false);
    }
  }

  async function handleRetrySync(): Promise<void> {
    const user = getAuthState().user;
    if (!user || busy()) {
      return;
    }
    setBusy(true);
    setActionMessage(undefined);
    try {
      await replayAccountSaveQueue(user.userId, getInMemoryApiToken());
    } finally {
      setBusy(false);
    }
  }

  async function handleImportGuest(): Promise<void> {
    const user = getAuthState().user;
    const token = getInMemoryApiToken();
    if (!user || !token || busy()) {
      return;
    }
    setBusy(true);
    setActionMessage(undefined);
    try {
      const outcome = await importGuestProgressIntoAccount(user.userId, token);
      setActionMessage(outcome.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut(): Promise<void> {
    if (busy()) {
      return;
    }
    setBusy(true);
    setActionMessage(undefined);
    setConfirmDelete(false);
    try {
      await signOutAccount();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(): Promise<void> {
    if (busy()) {
      return;
    }
    setBusy(true);
    setActionMessage(undefined);
    try {
      const outcome = await deleteSignedInAccount();
      setActionMessage(outcome.message);
      if (outcome.ok) {
        setConfirmDelete(false);
      }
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
          sincronizar progresso pessoal entre dispositivos.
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

      <Show when={actionMessage()}>
        {(message) => (
          <p
            role="status"
            aria-live="polite"
            class="rounded-xl border border-(--border-subtle) bg-(--surface-card) p-4 text-sm text-(--ink-primary)"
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
              Seus rascunhos e conclusões continuam salvos localmente neste navegador (
              {String(guestLessonCount())} lição(ões) com progresso local). O token de API de conta
              fica apenas em memória por 5 minutos quando você faz login.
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
          <div class="space-y-5">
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
                <div>
                  <dt class="font-semibold text-(--ink-muted)">XP verificado</dt>
                  <dd>
                    {String(getAccountSyncState().verifiedXpTotal)} XP (conquistas verificadas pelo
                    servidor, separado do progresso pessoal)
                  </dd>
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
                <Show when={getAccountSyncState().pendingCount > 0}>
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      void handleRetrySync();
                    }}
                    class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-subtle) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) disabled:opacity-60"
                  >
                    Tentar sincronizar ({String(getAccountSyncState().pendingCount)} pendente(s))
                  </button>
                </Show>
                <button
                  type="button"
                  disabled={busy()}
                  onClick={() => {
                    void handleSignOut();
                  }}
                  class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-subtle) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) disabled:opacity-60"
                >
                  Sair
                </button>
              </div>
            </section>

            <section
              aria-labelledby="progresso-conta-heading"
              class="space-y-4 rounded-2xl border border-(--border-subtle) bg-(--surface-card) p-5 sm:p-6"
            >
              <h2 id="progresso-conta-heading" class="text-lg font-semibold">
                Progresso sincronizado e importação de visitante
              </h2>
              <Show when={getAccountSyncState().message}>
                {(msg) => (
                  <p role="status" class="text-sm text-(--ink-muted)">
                    {msg()}
                  </p>
                )}
              </Show>

              <Show
                when={syncedLessonsList().length > 0}
                fallback={
                  <p class="text-sm text-(--ink-muted)">
                    Nenhuma lição sincronizada nesta conta ainda.
                  </p>
                }
              >
                <ul class="space-y-2 text-sm">
                  <For each={syncedLessonsList()}>
                    {(item) => (
                      <li class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--border-subtle) bg-(--surface-subtle) px-3 py-2">
                        <span class="font-medium">
                          {item.courseId} / {item.lessonId}
                        </span>
                        <span class="text-xs text-(--ink-muted)">
                          {String(item.completedExerciseIds.length)} atividade(s) ·{" "}
                          {item.progressSource === "imported_guest"
                            ? "Importado (pessoal, sem XP verificado)"
                            : "Prática sincronizada"}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>

              <Show when={guestLessonCount() > 0}>
                <div class="space-y-2 border-t border-(--border-subtle) pt-4">
                  <p class="text-sm text-(--ink-muted)">
                    Encontramos progresso local de visitante em {String(guestLessonCount())}{" "}
                    lição(ões). A importação é opcional, mantém o progresso como pessoal e não gera
                    XP verificado.
                  </p>
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      void handleImportGuest();
                    }}
                    class="inline-flex min-h-11 items-center rounded-lg bg-(--brand-accent) px-4 py-2.5 text-sm font-semibold text-(--brand-accent-ink) disabled:opacity-60"
                  >
                    Importar progresso de visitante
                  </button>
                </div>
              </Show>
            </section>

            <section
              aria-labelledby="exclusao-conta-heading"
              class="space-y-3 rounded-2xl border border-(--status-error-border) bg-(--surface-card) p-5 sm:p-6"
            >
              <h2 id="exclusao-conta-heading" class="text-lg font-semibold">
                Excluir conta
              </h2>
              <p class="text-sm text-(--ink-muted)">
                Revoga sua sessão ativa e remove os dados desta conta nos bancos de identidade e
                aprendizagem. Os rascunhos locais de visitante permanecem separados.
              </p>

              <Show
                when={confirmDelete()}
                fallback={
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => setConfirmDelete(true)}
                    class="inline-flex min-h-11 items-center rounded-lg border border-(--status-error-border) bg-(--status-error-bg) px-4 py-2.5 text-sm font-semibold text-(--status-error-ink) disabled:opacity-60"
                  >
                    Excluir minha conta
                  </button>
                }
              >
                <div class="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      void handleDeleteAccount();
                    }}
                    class="inline-flex min-h-11 items-center rounded-lg border border-(--status-error-border) bg-(--status-error-bg) px-4 py-2.5 text-sm font-semibold text-(--status-error-ink) disabled:opacity-60"
                  >
                    {busy() ? "Excluindo…" : "Confirmar exclusão permanente"}
                  </button>
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => setConfirmDelete(false)}
                    class="inline-flex min-h-11 items-center rounded-lg border border-(--border-subtle) bg-(--surface-subtle) px-4 py-2.5 text-sm font-semibold text-(--ink-primary) disabled:opacity-60"
                  >
                    Cancelar
                  </button>
                </div>
              </Show>
            </section>
          </div>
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
