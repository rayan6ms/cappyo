import { createColorScheme, createLocalStorage } from "@ui-sdk/core";

const COLOR_SCHEME_STORAGE_KEY = "cappyo-color-scheme";

export const colorScheme = createColorScheme({
  storage: createLocalStorage(COLOR_SCHEME_STORAGE_KEY),
  global: true,
});

export function syncColorSchemeMeta(choice: "system" | "light" | "dark"): void {
  if (typeof document === "undefined") {
    return;
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = choice === "system" ? "light dark" : choice;
  }
}
