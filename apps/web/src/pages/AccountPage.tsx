import type { PublicCatalog } from "@cappyo/content-build/types";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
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
  signInWithGoogle,
  signOutAccount,
  type AuthProviderAvailability,
} from "../auth/sessionStore";
import { LogOutIcon } from "../components/Icons";
import { ThemeSwitch } from "../components/ThemeSwitch";
import { fetchCatalog } from "../lib/contentClient";
import { loadAllLessonProgress } from "../storage/guestStore";

function syncedLessonsList() {
  return Object.values(getAccountSyncState().lessons);
}

export default function AccountPage() {
  const [catalog, setCatalog] = createSignal<PublicCatalog | undefined>();
  const [providers, setProviders] = createSignal<AuthProviderAvailability | undefined>();
  const [guestLessonCount, setGuestLessonCount] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [actionMessage, setActionMessage] = createSignal<string | undefined>();
  const [confirmDelete, setConfirmDelete] = createSignal(false);

  createEffect(
    () => true,
    () => {
      let cancelled = false;
      void fetchCatalog()
        .then((loaded) => {
          if (!cancelled) {
            setCatalog(loaded);
          }
        })
        .catch(() => undefined);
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

  const friendlyLessonTitles = createMemo(() => {
    const map = new Map<string, { courseTitle: string; lessonTitle: string }>();
    const loaded = catalog();
    if (!loaded) {
      return map;
    }
    for (const course of loaded.courses) {
      for (const mod of course.modules) {
        for (const lesson of mod.lessons) {
          map.set(`${course.id}:${lesson.id}`, {
            courseTitle: course.title,
            lessonTitle: lesson.title,
          });
        }
      }
    }
    return map;
  });

  function formatLessonTitle(courseId: string, lessonId: string): string {
    const match = friendlyLessonTitles().get(`${courseId}:${lessonId}`);
    if (match) {
      return `${match.courseTitle} · ${match.lessonTitle}`;
    }
    return `${courseId} · ${lessonId}`;
  }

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
    <div class="mx-auto flex w-full max-w-[540px] flex-col items-center gap-6 px-4 py-10">
      <div class="flex flex-col items-center text-center">
        <picture class="mb-3 w-28 select-none">
          <source srcset="/cappy/cappy-joinha.webp" type="image/webp" />
          <img
            src="/cappy/cappy-joinha.png"
            alt=""
            width="120"
            height="120"
            draggable={false}
            decoding="async"
            class="block h-auto w-full"
          />
        </picture>
        <h1 id="conteudo-principal" tabindex="-1" class="page-title">
          Sua conta Cappyo
        </h1>
        <p class="mt-1.5 mb-0 text-sm font-semibold text-(--ink-muted)">
          Entre com Google para guardar XP, sequência e progresso entre dispositivos, ou continue
          praticando como visitante neste navegador.
        </p>
      </div>

      <section aria-labelledby="aparencia-heading" class="cappy-card w-full space-y-3">
        <h2 id="aparencia-heading" class="m-0 text-base font-black text-(--ink-primary)">
          Aparência
        </h2>
        <ThemeSwitch />
      </section>

      <Show when={getAuthState().errorMessage}>
        {(message) => (
          <p
            role="alert"
            class="w-full rounded-2xl border-2 border-(--status-error-border) bg-(--status-error-bg) p-4 text-sm font-bold text-(--status-error-ink)"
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
            class="w-full rounded-2xl border-2 border-(--cappy-violet-border) bg-(--cappy-violet-light) p-4 text-sm font-bold text-(--cappy-violet-ink)"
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
            class="cappy-card flex w-full flex-col items-center gap-4 text-center"
          >
            <h2 id="entrar-heading" class="m-0 text-xl font-black text-(--ink-primary)">
              Modo visitante ativo
            </h2>
            <p class="m-0 text-sm font-semibold text-(--ink-muted)">
              Seus rascunhos e conclusões continuam salvos neste navegador (
              {String(guestLessonCount())} lição(ões) com progresso local).
            </p>

            <Show
              when={providers()?.googleEnabled}
              fallback={
                <p
                  role="status"
                  class="m-0 w-full rounded-2xl border-2 border-(--status-warn-border) bg-(--status-warn-bg) p-3.5 text-sm font-bold text-(--status-warn-ink)"
                >
                  {providers()
                    ? "O login com Google não está disponível neste ambiente. Você pode continuar praticando sem conta e todo o progresso fica salvo neste navegador."
                    : "Verificando opções de login disponíveis…"}
                </p>
              }
            >
              <button
                type="button"
                disabled={busy()}
                onClick={() => {
                  void handleGoogleSignIn();
                }}
                class="btn-3d btn-3d-violet w-full"
              >
                {busy() ? "Redirecionando…" : "Entrar com Google"}
              </button>
            </Show>

            <a href="/" class="btn-3d btn-3d-outline w-full">
              Continuar sem conta
            </a>
          </section>
        }
      >
        {(user) => (
          <div class="flex w-full flex-col gap-5">
            <section aria-labelledby="sessao-ativa-heading" class="cappy-card space-y-4">
              <h2 id="sessao-ativa-heading" class="m-0 text-lg font-black text-(--ink-primary)">
                Olá, {user().name ?? user().email?.split("@")[0] ?? "Aprendiz"}!
              </h2>

              <dl class="m-0 grid gap-2.5 text-sm">
                <div>
                  <dt class="font-extrabold text-(--ink-muted)">E-mail</dt>
                  <dd class="m-0 font-bold text-(--ink-primary)">
                    {user().email ?? "Não informado"}
                  </dd>
                </div>
                <div>
                  <dt class="font-extrabold text-(--ink-muted)">XP verificado</dt>
                  <dd class="m-0 font-bold text-(--cappy-violet-hover)">
                    {String(getAccountSyncState().verifiedXpTotal)} XP
                  </dd>
                </div>
              </dl>

              <div class="flex flex-wrap gap-3">
                <a href="/" class="btn-3d btn-3d-violet flex-1">
                  Continuar
                </a>
                <Show when={getAccountSyncState().pendingCount > 0}>
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      void handleRetrySync();
                    }}
                    class="btn-3d btn-3d-warning"
                  >
                    Sincronizar ({String(getAccountSyncState().pendingCount)})
                  </button>
                </Show>
                <button
                  type="button"
                  disabled={busy()}
                  onClick={() => {
                    void handleSignOut();
                  }}
                  class="btn-3d btn-3d-outline w-full"
                >
                  <LogOutIcon size={17} />
                  Sair
                </button>
              </div>
            </section>

            <section aria-labelledby="progresso-conta-heading" class="cappy-card space-y-4">
              <h2 id="progresso-conta-heading" class="m-0 text-lg font-black text-(--ink-primary)">
                Progresso sincronizado
              </h2>
              <Show when={getAccountSyncState().message}>
                {(msg) => (
                  <p role="status" class="m-0 text-sm font-bold text-(--ink-muted)">
                    {msg()}
                  </p>
                )}
              </Show>

              <Show
                when={syncedLessonsList().length > 0}
                fallback={
                  <p class="m-0 text-sm font-semibold text-(--ink-muted)">
                    Nenhuma lição sincronizada nesta conta ainda.
                  </p>
                }
              >
                <ul class="m-0 list-none space-y-2 p-0 text-sm">
                  <For each={syncedLessonsList()}>
                    {(item) => (
                      <li class="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-(--border-subtle) bg-(--surface-subtle) px-3.5 py-2">
                        <span class="font-extrabold text-(--ink-primary)">
                          {formatLessonTitle(item.courseId, item.lessonId)}
                        </span>
                        <span class="text-xs font-bold text-(--ink-muted)">
                          {String(item.completedExerciseIds.length)} atividade(s) ·{" "}
                          {item.progressSource === "imported_guest" ? "Importada" : "Sincronizada"}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>

              <Show when={guestLessonCount() > 0}>
                <div class="space-y-3 border-t-2 border-(--border-subtle) pt-4">
                  <p class="m-0 text-sm font-semibold text-(--ink-muted)">
                    Encontramos progresso salvo como visitante em {String(guestLessonCount())}{" "}
                    lição(ões). Você pode trazer esse progresso para sua conta.
                  </p>
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      void handleImportGuest();
                    }}
                    class="btn-3d btn-3d-violet w-full"
                  >
                    Importar progresso
                  </button>
                </div>
              </Show>
            </section>

            <section
              aria-labelledby="exclusao-conta-heading"
              class="space-y-3 rounded-2xl border-2 border-(--status-error-border) bg-(--surface-card) p-5"
            >
              <h2
                id="exclusao-conta-heading"
                class="m-0 text-lg font-black text-(--status-error-ink)"
              >
                Excluir conta
              </h2>
              <p class="m-0 text-sm font-semibold text-(--ink-muted)">
                Encerra sua sessão e remove os dados desta conta. O progresso salvo como visitante
                neste navegador continua intacto.
              </p>

              <Show
                when={confirmDelete()}
                fallback={
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      setConfirmDelete(true);
                    }}
                    class="btn-3d btn-3d-danger"
                  >
                    Excluir conta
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
                    class="btn-3d btn-3d-danger"
                  >
                    {busy() ? "Excluindo…" : "Confirmar exclusão"}
                  </button>
                  <button
                    type="button"
                    disabled={busy()}
                    onClick={() => {
                      setConfirmDelete(false);
                    }}
                    class="btn-3d btn-3d-outline"
                  >
                    Cancelar
                  </button>
                </div>
              </Show>
            </section>
          </div>
        )}
      </Show>
    </div>
  );
}
