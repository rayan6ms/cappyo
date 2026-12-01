import { useRouteMatches } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, Loading } from "solid-js";
import { paths } from "../router";

interface ShellLayoutProps {
  children?: JSX.Element;
}

export function ShellLayout(props: ShellLayoutProps) {
  const matches = useRouteMatches();

  createEffect(
    () => matches().at(-1)?.route.info?.title,
    (title) => {
      document.title = title ?? "Cappyo — Programação em lições curtas";
    },
  );

  return (
    <div class="flex min-h-dvh flex-col">
      <a href="#conteudo-principal" class="skip-link visually-hidden">
        Ir para o conteúdo principal
      </a>

      <header class="border-b border-(--border-subtle) bg-(--surface-card)">
        <div class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <a
            href={paths()}
            class="inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-(--ink-primary) no-underline"
          >
            Cappyo
          </a>

          <nav aria-label="Navegação principal">
            <ul class="m-0 flex list-none flex-wrap items-center gap-2 p-0">
              <li>
                <a href={paths()} class="nav-link">
                  Início
                </a>
              </li>
              <li>
                <a href={paths.conta} class="nav-link">
                  Conta
                </a>
              </li>
              <li>
                <a href={paths.sobre} class="nav-link">
                  Sobre
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </header>

      <main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <Loading
          fallback={
            <p role="status" class="text-sm text-(--ink-muted)">
              Carregando…
            </p>
          }
        >
          {props.children}
        </Loading>
      </main>

      <footer class="border-t border-(--border-subtle) bg-(--surface-card)">
        <div class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-sm text-(--ink-muted) sm:px-6">
          <p class="m-0">Cappyo — Licença MIT</p>
          <p class="m-0">Prática local no navegador</p>
        </div>
      </footer>
    </div>
  );
}
