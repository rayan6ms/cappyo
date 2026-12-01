import { useRouteMatches } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Loading, Show } from "solid-js";
import { getAuthState } from "../auth/sessionStore";
import { loadActiveActorProgressMap } from "../lib/courseNavigation";
import {
  DAILY_XP_GOAL,
  deriveLearnerStats,
  getLearnerStatsVersion,
  getVerifiedXpBonus,
  type LearnerStatsSummary,
} from "../lib/learnerStats";
import { paths } from "../router";
import { FlameIcon, GemIcon, StarIcon, UserRoundIcon } from "./Icons";

interface ShellLayoutProps {
  children?: JSX.Element;
}

const DEFAULT_STATS: LearnerStatsSummary = {
  xp: 0,
  dailyXp: 0,
  dailyGoal: DAILY_XP_GOAL,
  streak: 0,
  level: 1,
  xpInLevel: 0,
  completedLessonsToday: 0,
};

export function ShellLayout(props: ShellLayoutProps) {
  const matches = useRouteMatches();
  const [stats, setStats] = createSignal<LearnerStatsSummary>(DEFAULT_STATS);

  const isMinimalChrome = createMemo(() => matches().at(-1)?.route.info?.chrome === "minimal");

  createEffect(
    () => matches().at(-1)?.route.info?.title,
    (title) => {
      document.title = title ?? "Cappyo — Aprenda programação jogando";
    },
  );

  createEffect(
    () => {
      const auth = getAuthState();
      return {
        accountId: auth.status === "authenticated" ? auth.user?.userId : undefined,
        verifiedXp: getVerifiedXpBonus(),
        version: getLearnerStatsVersion(),
      };
    },
    ({ accountId, verifiedXp }) => {
      let cancelled = false;
      void loadActiveActorProgressMap(accountId)
        .then((progressMap) => {
          if (!cancelled) {
            setStats(deriveLearnerStats(progressMap, verifiedXp));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setStats(DEFAULT_STATS);
          }
        });
      return () => {
        cancelled = true;
      };
    },
  );

  return (
    <div class="flex min-h-dvh flex-col bg-(--surface-canvas)">
      <a href="#conteudo-principal" class="skip-link visually-hidden">
        Ir para o conteúdo principal
      </a>

      <Show when={!isMinimalChrome()}>
        <header class="cappy-site-header">
          <div class="cappy-site-header-inner">
            <a href={paths()} class="cappy-brand">
              <picture>
                <source srcset="/logo.webp" type="image/webp" />
                <img
                  src="/logo.png"
                  alt="Cappyo — voltar para o início"
                  width="75"
                  height="52"
                  class="cappy-brand-logo"
                  decoding="async"
                />
              </picture>
            </a>

            <nav class="cappy-site-nav" aria-label="Navegação principal">
              <a href={paths()} class="cappy-site-nav-link">
                Início
              </a>
              <a href={paths.progresso} class="cappy-site-nav-link">
                Progresso
              </a>
              <a href={paths.laboratorio} class="cappy-site-nav-link">
                Laboratório
              </a>
              <a href={paths.sobre} class="cappy-site-nav-link">
                Sobre
              </a>
            </nav>

            <div class="cappy-header-stats" aria-label="Resumo do aprendiz">
              <span class="cappy-stat-pill cappy-stat-fogo" title="Dias seguidos">
                <FlameIcon size={18} filled />
                <span>{stats().streak}</span>
                <span class="visually-hidden"> dias seguidos</span>
              </span>
              <span class="cappy-stat-pill cappy-stat-xp" title="XP total">
                <GemIcon size={18} filled />
                <span>{stats().xp}</span>
                <span class="visually-hidden"> XP</span>
              </span>
              <span class="cappy-stat-pill cappy-stat-nivel" title="Nível">
                <StarIcon size={18} filled />
                <span class="visually-hidden">Nível </span>
                <span>{stats().level}</span>
              </span>
            </div>

            <a href={paths.conta} class="cappy-avatar-link" aria-label="Abrir perfil">
              <UserRoundIcon size={18} />
            </a>
          </div>
        </header>
      </Show>

      <main class={isMinimalChrome() ? "flex flex-1 flex-col" : "w-full flex-1"}>
        <Loading
          fallback={
            <div role="status" class="mx-auto max-w-4xl px-4 py-12 text-center">
              <p class="text-sm font-bold text-(--ink-muted)">Carregando…</p>
            </div>
          }
        >
          {props.children}
        </Loading>
      </main>

      <Show when={!isMinimalChrome()}>
        <footer class="cappy-site-footer">
          <p class="m-0 font-bold">&copy; {new Date().getFullYear()} Cappyo — Licença MIT</p>
          <p class="cappy-site-footer-links m-0">
            <a href="https://github.com/nguysutf/cappyo" target="_blank" rel="noopener noreferrer">
              Código no GitHub
            </a>
            <a href={paths["design-system"]}>Design system</a>
            <a href={paths.sobre}>Sobre</a>
          </p>
        </footer>
      </Show>
    </div>
  );
}
