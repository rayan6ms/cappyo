import { createRouter, memoryHistory } from "@solidjs/router";
import { render } from "@solidjs/web";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, test } from "vitest";
import { ShellLayout } from "./components/ShellLayout";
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
});

describe("Cappyo web shell", () => {
  test("renders semantic landmarks, skip link, title, and toggles UI SDK disclosure", async () => {
    const root = mountAt("/");
    await settle();

    expect(document.title).toBe("Início | Cappyo");

    const skipLink = root.querySelector<HTMLAnchorElement>('a[href="#conteudo-principal"]');
    const heading = root.querySelector<HTMLHeadingElement>("h1#conteudo-principal");
    expect(skipLink?.textContent).toContain("Ir para o conteúdo principal");
    expect(heading?.getAttribute("tabindex")).toBe("-1");

    const homeNavLink = root.querySelector<HTMLAnchorElement>('nav a[href="/"]');
    expect(homeNavLink?.getAttribute("aria-current")).toBe("page");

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
    expect(panel?.textContent).toContain("IndexedDB");
    expect(document.activeElement).toBe(trigger);

    trigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    trigger?.click();
    await settle();

    expect(trigger?.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector('[data-slot="collapsible-panel"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test("loads /sobre directly and updates title and current nav link", async () => {
    const root = mountAt("/sobre");
    await settle();

    expect(document.title).toBe("Sobre o Cappyo | Cappyo");
    expect(root.querySelector("h1")?.textContent).toBe("Sobre o Cappyo");
    expect(root.querySelector('nav a[href="/sobre"]')?.getAttribute("aria-current")).toBe("page");
    expect(Router.match("/sobre")).toHaveLength(1);
  });

  test("renders Portuguese not-found view for unknown routes", async () => {
    const root = mountAt("/rota-inexistente");
    await settle();

    expect(document.title).toBe("Página não encontrada | Cappyo");
    expect(root.querySelector("h1")?.textContent).toBe("Página não encontrada");
  });
});
