import { createRouter, memoryHistory } from "@solidjs/router";
import { render } from "@solidjs/web";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ShellLayout } from "./components/ShellLayout";
import { colorScheme } from "./lib/themePreference";
import { appRoutes, Router } from "./router";

let dispose: (() => void) | undefined;
let container: HTMLDivElement | undefined;

function mountAt(url: string) {
  container = document.createElement("div");
  document.body.append(container);
  const TestRouter = createRouter({
    routes: appRoutes,
    history: memoryHistory(url),
  });
  dispose = render(
    () => <TestRouter>{(props) => <ShellLayout>{props.children}</ShellLayout>}</TestRouter>,
    container,
  );
  return container;
}

afterEach(() => {
  dispose?.();
  dispose = undefined;
  container?.remove();
  container = undefined;
  document.title = "";
  localStorage.clear();
  colorScheme.set("system");
  document.documentElement.removeAttribute("data-color-scheme");
  vi.restoreAllMocks();
});

describe("Cappyo web shell", () => {
  test("renders 3-tier navigation landmarks, skip link, secondary footer, and toggles UI SDK disclosure", async () => {
    const root = mountAt("/");
    await settle();

    expect(document.title).toBe("Início | Cappyo");

    const skipLink = root.querySelector<HTMLAnchorElement>('a[href="#conteudo-principal"]');
    const heading = root.querySelector<HTMLHeadingElement>("h1#conteudo-principal");
    expect(skipLink?.textContent).toContain("Ir para o conteúdo principal");
    expect(heading?.getAttribute("tabindex")).toBe("-1");

    const primaryNavLinks = Array.from(
      root.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Navegação principal"] a'),
    ).map((link) => link.getAttribute("href"));
    expect(primaryNavLinks).toEqual(["/", "/progresso", "/laboratorio", "/conta"]);

    const homeNavLink = root.querySelector<HTMLAnchorElement>('nav a[href="/"]');
    expect(homeNavLink?.getAttribute("aria-current")).toBe("page");

    expect(root.querySelector('footer a[href="/sobre"]')).not.toBeNull();
    expect(root.querySelector('footer a[href="/design-system"]')).not.toBeNull();

    await vi.waitFor(() => {
      expect(root.querySelector('[data-slot="collapsible-trigger"]')).not.toBeNull();
    });
    const trigger = root.querySelector<HTMLButtonElement>('[data-slot="collapsible-trigger"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.getAttribute("aria-expanded")).toBe("false");
    expect(trigger?.getAttribute("aria-disabled")).toBeNull();
    expect(root.querySelector('[data-slot="collapsible-panel"]')).toBeNull();

    trigger?.focus();
    trigger?.click();
    await settle();

    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
    expect(trigger?.hasAttribute("data-open")).toBe(true);
    const panel = root.querySelector<HTMLElement>('[data-slot="collapsible-panel"]');
    expect(panel).not.toBeNull();
    expect(trigger?.getAttribute("aria-controls")).toBe(panel?.id);
    expect(panel?.textContent).toContain("salvos neste navegador");
    expect(panel?.textContent).not.toContain("IndexedDB");
    expect(document.activeElement).toBe(trigger);

    trigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    trigger?.click();
    await settle();

    expect(trigger?.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector('[data-slot="collapsible-panel"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test("toggles light and dark color scheme via UI SDK Switch and Preferences", async () => {
    const root = mountAt("/");
    await settle();

    await vi.waitFor(() => {
      expect(root.querySelector('[data-slot="switch"][aria-label="Tema escuro"]')).not.toBeNull();
    });
    const themeSwitch = root.querySelector<HTMLButtonElement>(
      '[data-slot="switch"][aria-label="Tema escuro"]',
    );
    expect(themeSwitch).not.toBeNull();
    expect(themeSwitch?.getAttribute("role")).toBe("switch");
    expect(themeSwitch?.getAttribute("aria-checked")).toBe("false");

    themeSwitch?.click();
    await settle();

    expect(themeSwitch?.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.getAttribute("data-color-scheme")).toBe("dark");
    expect(localStorage.getItem("cappyo-color-scheme")).toBe("dark");

    themeSwitch?.click();
    await settle();

    expect(themeSwitch?.getAttribute("aria-checked")).toBe("false");
    expect(document.documentElement.getAttribute("data-color-scheme")).toBe("light");
    expect(localStorage.getItem("cappyo-color-scheme")).toBe("light");
  });

  test("opens course switcher popover on demand and closes with Escape returning focus", async () => {
    const root = mountAt("/");
    await settle();

    const switcherTrigger = root.querySelector<HTMLButtonElement>(
      '[data-testid="course-switcher-trigger"]',
    );
    expect(switcherTrigger).not.toBeNull();
    expect(switcherTrigger?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-testid="course-switcher-popover"]')).toBeNull();

    switcherTrigger?.focus();
    switcherTrigger?.click();
    await settle();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="course-switcher-popover"]')).not.toBeNull();
    });

    const popover = document.querySelector<HTMLElement>('[data-testid="course-switcher-popover"]');
    expect(switcherTrigger?.getAttribute("aria-expanded")).toBe("true");
    expect(popover?.textContent).toContain("Trocar trilha");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();

    expect(switcherTrigger?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-testid="course-switcher-popover"]')).toBeNull();
    expect(document.activeElement).toBe(switcherTrigger);
  });

  test("loads /sobre directly and renders secondary route metadata", async () => {
    const root = mountAt("/sobre");
    await settle();

    expect(document.title).toBe("Sobre o Cappyo | Cappyo");
    expect(root.querySelector("h1")?.textContent).toBe("Sobre o Cappyo");
    expect(root.querySelector('footer a[href="/sobre"]')).not.toBeNull();
    expect(Router.match("/sobre")).toHaveLength(1);
  });

  test("renders Portuguese not-found view for unknown routes", async () => {
    const root = mountAt("/rota-inexistente");
    await settle();

    expect(document.title).toBe("Página não encontrada | Cappyo");
    expect(root.querySelector("h1")?.textContent).toBe("Página não encontrada");
  });
});
