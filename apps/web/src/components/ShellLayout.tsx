import { useLocation, useRouteMatches } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Preferences } from "@ui-sdk/solid/preferences";
import { createEffect, createMemo, createSignal, lazy, Loading, onCleanup, Show } from "solid-js";
import { getAuthState } from "../auth/authSignal";
import { loadActiveActorProgressMap, type LessonProgressSummary } from "../lib/courseNavigation";
import {
  DAILY_XP_GOAL,
  deriveLearnerStats,
  getCourseThemeTone,
  getLearnerStatsVersion,
  getVerifiedXpBonus,
  type LearnerStatsSummary,
} from "../lib/learnerStats";
import { colorScheme } from "../lib/themePreference";
import { paths } from "../router";
import { CappyLoading } from "./CappyLoading";
import {
  ChevronDownIcon,
  FlameIcon,
  FlaskIcon,
  HomeIcon,
  StarIcon,
  TrophyIcon,
  UserRoundIcon,
  ZapIcon,
} from "./Icons";

const ThemeSwitch = lazy(() =>
  import("./ThemeSwitch").then((mod) => ({ default: mod.ThemeSwitch })),
);
const CourseSwitcherPopover = lazy(() => import("./CourseSwitcherPopover"));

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

const COURSE_LABELS: Record<string, { code: string; name: string }> = {
  sql: { code: "SQL", name: "SQL" },
  javascript: { code: "JS", name: "JavaScript" },
  html: { code: "HTML", name: "HTML" },
  css: { code: "CSS", name: "CSS" },
  python: { code: "PY", name: "Python" },
};

export function ShellLayout(props: ShellLayoutProps) {
  const matches = useRouteMatches();
  const location = useLocation();
  const [progressMap, setProgressMap] = createSignal<Record<string, LessonProgressSummary>>({});
  const [stats, setStats] = createSignal<LearnerStatsSummary>(DEFAULT_STATS);
  const [switcherMounted, setSwitcherMounted] = createSignal(false);
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  const [switcherAnchor, setSwitcherAnchor] = createSignal<HTMLButtonElement | undefined>();
  const [isMobileViewport, setIsMobileViewport] = createSignal(
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 699px)").matches
      : false,
  );

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(max-width: 699px)");
    const onViewportChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches);
    };
    mq.addEventListener("change", onViewportChange);
    onCleanup(() => {
      mq.removeEventListener("change", onViewportChange);
    });
  }

  const isMinimalChrome = createMemo(() => matches().at(-1)?.route.info?.chrome === "minimal");

  const activeCourseId = createMemo(() => {
    const match = /^\/cursos\/([^/]+)/.exec(location.pathname);
    return match?.[1];
  });

  const activeCourseBadge = createMemo(() => {
    const id = activeCourseId();
    const entry = id ? COURSE_LABELS[id] : undefined;
    if (id && entry) {
      return {
        ...entry,
        tone: getCourseThemeTone(id),
      };
    }
    return { code: "5", name: "Trilhas", tone: "primary" as const };
  });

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
        minimal: isMinimalChrome(),
        accountId: auth.status === "authenticated" ? auth.user?.userId : undefined,
        verifiedXp: getVerifiedXpBonus(),
        version: getLearnerStatsVersion(),
      };
    },
    ({ minimal, accountId, verifiedXp }) => {
      if (minimal) {
        return undefined;
      }
      let cancelled = false;
      void loadActiveActorProgressMap(accountId)
        .then((loadedProgress) => {
          if (!cancelled) {
            setProgressMap(loadedProgress);
            setStats(deriveLearnerStats(loadedProgress, verifiedXp));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setProgressMap({});
            setStats(DEFAULT_STATS);
          }
        });
      return () => {
        cancelled = true;
      };
    },
  );

  function toggleCourseSwitcher(): void {
    setSwitcherMounted(true);
    setSwitcherOpen((open) => !open);
  }

  return (
    <Preferences preferences={[colorScheme]}>
      <div
        class={
          isMinimalChrome() ? "flex min-h-dvh flex-col bg-(--surface-canvas)" : "cappy-app-shell"
        }
      >
        <a href="#conteudo-principal" class="skip-link visually-hidden">
          Ir para o conteúdo principal
        </a>

        <Show when={!isMinimalChrome()}>
          <aside class="cappy-sidebar" aria-label="Barra lateral">
            <a href={paths()} class="cappy-sidebar-brand">
              <picture>
                <source srcset="/logo.webp" type="image/webp" />
                <img
                  src="/logo.png"
                  alt="Cappyo — voltar para o início"
                  width="72"
                  height="50"
                  class="cappy-brand-logo"
                  decoding="async"
                />
              </picture>
            </a>

            <nav class="cappy-nav" aria-label="Navegação principal">
              <a
                href={paths()}
                aria-current={location.pathname === "/" ? "page" : undefined}
                title="Início"
                class="cappy-nav-link"
              >
                <HomeIcon size={22} />
                <span class="cappy-nav-label">Início</span>
              </a>
              <a
                href={paths.progresso}
                aria-current={location.pathname === "/progresso" ? "page" : undefined}
                title="Progresso"
                class="cappy-nav-link"
              >
                <TrophyIcon size={22} />
                <span class="cappy-nav-label">Progresso</span>
              </a>
              <a
                href={paths.laboratorio}
                aria-current={location.pathname === "/laboratorio" ? "page" : undefined}
                title="Laboratório"
                class="cappy-nav-link"
              >
                <FlaskIcon size={22} />
                <span class="cappy-nav-label">Laboratório</span>
              </a>
              <a
                href={paths.conta}
                aria-current={
                  location.pathname === "/conta" || location.pathname === "/auth"
                    ? "page"
                    : undefined
                }
                title="Conta"
                class="cappy-nav-link"
              >
                <UserRoundIcon size={22} />
                <span class="cappy-nav-label">Conta</span>
              </a>
            </nav>

            <div class="cappy-sidebar-footer">
              <span class="cappy-sidebar-theme-label">Tema escuro</span>
              <Show when={!isMobileViewport()}>
                <Loading fallback={<span class="inline-block h-6 w-[52px] shrink-0" />}>
                  <ThemeSwitch compact />
                </Loading>
              </Show>
            </div>
          </aside>
        </Show>

        <div class={isMinimalChrome() ? "flex flex-1 flex-col" : "cappy-shell-workspace"}>
          <Show when={!isMinimalChrome()}>
            <header class="cappy-topbar">
              <div class="cappy-topbar-inner">
                <button
                  ref={setSwitcherAnchor}
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={switcherOpen() ? "true" : "false"}
                  data-testid="course-switcher-trigger"
                  onClick={toggleCourseSwitcher}
                  class={`cappy-course-switcher-btn theme-${activeCourseBadge().tone}`}
                >
                  <span class="cappy-course-dot" aria-hidden="true">
                    {activeCourseBadge().code}
                  </span>
                  <span>{activeCourseBadge().name}</span>
                  <span class="visually-hidden"> — trocar curso</span>
                  <ChevronDownIcon size={16} />
                </button>

                <div class="flex items-center gap-3">
                  <div class="cappy-header-stats" aria-label="Resumo do aprendiz">
                    <a
                      href={paths.progresso}
                      class="cappy-stat-pill cappy-stat-fogo"
                      title="Dias seguidos"
                    >
                      <FlameIcon size={18} filled />
                      <span>{stats().streak}</span>
                      <span class="visually-hidden"> dias seguidos</span>
                    </a>
                    <a
                      href={paths.progresso}
                      class="cappy-stat-pill cappy-stat-xp"
                      title="XP total"
                    >
                      <ZapIcon size={18} filled />
                      <span>{stats().xp}</span>
                      <span class="visually-hidden"> XP</span>
                    </a>
                    <a
                      href={paths.progresso}
                      class="cappy-stat-pill cappy-stat-nivel"
                      title="Nível"
                    >
                      <StarIcon size={18} filled />
                      <span class="visually-hidden">Nível </span>
                      <span>{stats().level}</span>
                    </a>
                  </div>

                  <Show when={isMobileViewport()}>
                    <span class="cappy-mobile-theme">
                      <Loading fallback={<span class="inline-block h-6 w-[52px] shrink-0" />}>
                        <ThemeSwitch compact />
                      </Loading>
                    </span>
                  </Show>
                </div>
              </div>
            </header>

            <Show when={switcherMounted()}>
              <Loading fallback={null}>
                <CourseSwitcherPopover
                  open={switcherOpen()}
                  onOpenChange={setSwitcherOpen}
                  anchor={switcherAnchor()}
                  activeCourseId={activeCourseId()}
                  progressMap={progressMap()}
                />
              </Loading>
            </Show>
          </Show>

          <main class={isMinimalChrome() ? "flex flex-1 flex-col" : "w-full flex-1"}>
            <Loading fallback={<CappyLoading fullHeight />}>{props.children}</Loading>
          </main>

          <Show when={!isMinimalChrome()}>
            <footer class="cappy-site-footer">
              <p class="m-0 font-bold">&copy; {new Date().getFullYear()} Cappyo — Licença MIT</p>
              <p class="cappy-site-footer-links m-0">
                <a href={paths.sobre}>Sobre</a>
                <a href={paths["design-system"]}>Design system</a>
                <a
                  href="https://github.com/nguysutf/cappyo"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Código no GitHub
                </a>
              </p>
            </footer>
          </Show>
        </div>
      </div>
    </Preferences>
  );
}
