import { usePreference } from "@ui-sdk/solid/preferences";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { createEffect, Show } from "solid-js";
import { colorScheme, syncColorSchemeMeta } from "../lib/themePreference";
import { MoonIcon, SunIcon } from "./Icons";

interface ThemeSwitchProps {
  compact?: boolean;
}

function handleToggle(checked: boolean): void {
  colorScheme.set(checked ? "dark" : "light");
}

export function ThemeSwitch(props: ThemeSwitchProps) {
  const scheme = usePreference(colorScheme);

  createEffect(
    () => scheme().value,
    (value) => {
      syncColorSchemeMeta(value);
    },
  );

  const isDark = () => {
    const state = scheme();
    return state.resolved === "dark";
  };

  return (
    <Show
      when={props.compact}
      fallback={
        <div class="flex flex-wrap items-center justify-between gap-3">
          <label
            for="theme-switch-account"
            class="flex flex-1 cursor-pointer flex-col gap-0.5 text-start"
          >
            <span class="text-sm font-extrabold text-(--ink-primary)">Tema escuro</span>
            <span class="text-xs font-semibold text-(--ink-muted)">
              {scheme().value === "system"
                ? `Seguindo o sistema (${isDark() ? "escuro" : "claro"})`
                : isDark()
                  ? "Ativado manualmente"
                  : "Tema claro ativado"}
            </span>
          </label>

          <div class="flex items-center gap-3">
            <Show when={scheme().value !== "system"}>
              <button
                type="button"
                onClick={() => {
                  colorScheme.set("system");
                }}
                class="min-h-9 rounded-xl border-2 border-(--border-subtle) bg-(--surface-subtle) px-3 py-1 text-xs font-extrabold text-(--ink-muted) hover:text-(--ink-primary)"
              >
                Automático
              </button>
            </Show>

            <Switch
              id="theme-switch-account"
              checked={isDark()}
              onCheckedChange={handleToggle}
              aria-label="Tema escuro"
              class="cappy-switch"
            >
              <SwitchThumb class="cappy-switch-thumb">
                <Show when={isDark()} fallback={<SunIcon size={15} />}>
                  <MoonIcon size={15} />
                </Show>
              </SwitchThumb>
            </Switch>
          </div>
        </div>
      }
    >
      <Switch
        checked={isDark()}
        onCheckedChange={handleToggle}
        aria-label="Tema escuro"
        title={isDark() ? "Tema escuro ativado" : "Tema claro ativado"}
        class="cappy-switch"
      >
        <SwitchThumb class="cappy-switch-thumb">
          <Show when={isDark()} fallback={<SunIcon size={15} />}>
            <MoonIcon size={15} />
          </Show>
        </SwitchThumb>
      </Switch>
    </Show>
  );
}
