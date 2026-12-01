import type { CssFixtureSpec } from "@cappyo/content-build/types";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import type { CssPreviewPreferences } from "../runners/domRunner";
import { resolveIsolatedPlaygroundOrigin } from "../runners/playgroundOrigin";

export interface HtmlPreviewFrameProps {
  courseId: string;
  mode?: "html" | "css";
  html?: string;
  parseMode?: "fragment" | "document";
  cssFixture?: CssFixtureSpec | undefined;
  css?: string;
  onIframeChange?: (iframe: HTMLIFrameElement | undefined) => void;
  onReadyChange?: (ready: boolean) => void;
  onCssPreferencesChange?: (prefs: CssPreviewPreferences) => void;
}

function isReadyMessage(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as { type?: unknown }).type === "cappyo:playground-ready"
  );
}

type WidthPreset = "auto" | "360" | "800";

function widthPresetToPx(preset: WidthPreset): number | undefined {
  if (preset === "360") {
    return 360;
  }
  if (preset === "800") {
    return 800;
  }
  return undefined;
}

export default function HtmlPreviewFrame(props: HtmlPreviewFrameProps) {
  const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
  const [ready, setReady] = createSignal(false);
  const [widthPreset, setWidthPreset] = createSignal<WidthPreset>("auto");
  const [colorScheme, setColorScheme] = createSignal<"light" | "dark">("light");
  const [reducedMotion, setReducedMotion] = createSignal<"no-preference" | "reduce">(
    "no-preference",
  );
  let iframeRef: HTMLIFrameElement | undefined;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;

  const isCssMode = () => (props.mode ?? "html") === "css";

  function postPreview(payload: {
    mode: "html" | "css";
    courseId: string;
    parseMode: "fragment" | "document";
    html: string;
    cssFixture: CssFixtureSpec | undefined;
    css: string;
    colorScheme: "light" | "dark";
    reducedMotion: "no-preference" | "reduce";
    previewWidth: number | undefined;
  }): void {
    if (!playgroundOrigin || !iframeRef?.contentWindow) {
      return;
    }
    if (payload.mode === "css") {
      if (!payload.cssFixture) {
        return;
      }
      iframeRef.contentWindow.postMessage(
        {
          type: "cappyo:css-preview",
          courseId: payload.courseId,
          fixture: payload.cssFixture,
          css: payload.css,
          colorScheme: payload.colorScheme,
          reducedMotion: payload.reducedMotion,
          ...(payload.previewWidth !== undefined ? { previewWidth: payload.previewWidth } : {}),
        },
        playgroundOrigin,
      );
      return;
    }

    iframeRef.contentWindow.postMessage(
      {
        type: "cappyo:html-preview",
        courseId: payload.courseId,
        parseMode: payload.parseMode,
        html: payload.html,
      },
      playgroundOrigin,
    );
  }

  function handleWindowMessage(event: MessageEvent<unknown>): void {
    if (!playgroundOrigin || !iframeRef) {
      return;
    }
    if (event.origin !== playgroundOrigin || event.source !== iframeRef.contentWindow) {
      return;
    }
    if (isReadyMessage(event.data)) {
      setReady(true);
      props.onReadyChange?.(true);
      postPreview({
        mode: props.mode ?? "html",
        courseId: props.courseId,
        parseMode: props.parseMode ?? "fragment",
        html: props.html ?? "",
        cssFixture: props.cssFixture,
        css: props.css ?? "",
        colorScheme: colorScheme(),
        reducedMotion: reducedMotion(),
        previewWidth: widthPresetToPx(widthPreset()),
      });
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("message", handleWindowMessage);
  }

  onCleanup(() => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("message", handleWindowMessage);
    }
    props.onReadyChange?.(false);
    props.onIframeChange?.(undefined);
  });

  createEffect(
    () => ({
      colorScheme: colorScheme(),
      reducedMotion: reducedMotion(),
      previewWidth: widthPresetToPx(widthPreset()),
    }),
    ({ colorScheme: nextScheme, reducedMotion: nextMotion, previewWidth: nextWidth }) => {
      props.onCssPreferencesChange?.({
        colorScheme: nextScheme,
        reducedMotion: nextMotion,
        ...(nextWidth !== undefined ? { previewWidth: nextWidth } : {}),
      });
    },
  );

  createEffect(
    () => ({
      isReady: ready(),
      mode: props.mode ?? "html",
      courseId: props.courseId,
      parseMode: props.parseMode ?? "fragment",
      html: props.html ?? "",
      cssFixture: props.cssFixture,
      css: props.css ?? "",
      colorScheme: colorScheme(),
      reducedMotion: reducedMotion(),
      previewWidth: widthPresetToPx(widthPreset()),
    }),
    (state) => {
      if (!state.isReady) {
        return;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        postPreview(state);
      }, 120);
    },
  );

  return (
    <section
      aria-labelledby="html-preview-heading"
      data-testid="html-preview-section"
      class="space-y-3 rounded-2xl border-2 border-(--border-subtle) bg-(--surface-card) p-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 id="html-preview-heading" class="text-sm font-extrabold text-(--ink-primary)">
          Prévia isolada
        </h4>
        <span class="rounded-full bg-(--surface-subtle) px-2.5 py-0.5 text-xs font-bold text-(--ink-muted)">
          {playgroundOrigin
            ? "Origem separada · rede bloqueada por CSP"
            : "Origem isolada não configurada"}
        </span>
      </div>

      <Show when={isCssMode()}>
        <div
          role="group"
          aria-label="Controles da prévia de CSS"
          data-testid="css-preview-controls"
          class="flex flex-wrap items-center gap-3 text-xs"
        >
          <div
            class="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Largura da prévia"
          >
            <span class="font-extrabold text-(--ink-muted)">Largura:</span>
            {(
              [
                { id: "auto", label: "Auto" },
                { id: "360", label: "360px" },
                { id: "800", label: "800px" },
              ] as const
            ).map((option) => (
              <button
                type="button"
                aria-pressed={widthPreset() === option.id ? "true" : "false"}
                onClick={() => {
                  setWidthPreset(option.id);
                }}
                class={`min-h-9 rounded-xl border-2 px-3 py-1 font-extrabold transition-colors ${
                  widthPreset() === option.id
                    ? "border-(--cappy-violet) bg-(--cappy-violet) text-white"
                    : "border-(--border-subtle) bg-(--surface-canvas) text-(--ink-primary) hover:bg-(--surface-subtle)"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Tema da prévia">
            <span class="font-extrabold text-(--ink-muted)">Tema:</span>
            {(
              [
                { id: "light", label: "Claro" },
                { id: "dark", label: "Escuro" },
              ] as const
            ).map((option) => (
              <button
                type="button"
                aria-pressed={colorScheme() === option.id ? "true" : "false"}
                onClick={() => {
                  setColorScheme(option.id);
                }}
                class={`min-h-9 rounded-xl border-2 px-3 py-1 font-extrabold transition-colors ${
                  colorScheme() === option.id
                    ? "border-(--cappy-violet) bg-(--cappy-violet) text-white"
                    : "border-(--border-subtle) bg-(--surface-canvas) text-(--ink-primary) hover:bg-(--surface-subtle)"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div
            class="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Preferência de movimento da prévia"
          >
            <span class="font-extrabold text-(--ink-muted)">Movimento:</span>
            {(
              [
                { id: "no-preference", label: "Normal" },
                { id: "reduce", label: "Reduzido" },
              ] as const
            ).map((option) => (
              <button
                type="button"
                aria-pressed={reducedMotion() === option.id ? "true" : "false"}
                onClick={() => {
                  setReducedMotion(option.id);
                }}
                class={`min-h-9 rounded-xl border-2 px-3 py-1 font-extrabold transition-colors ${
                  reducedMotion() === option.id
                    ? "border-(--cappy-violet) bg-(--cappy-violet) text-white"
                    : "border-(--border-subtle) bg-(--surface-canvas) text-(--ink-primary) hover:bg-(--surface-subtle)"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </Show>

      <Show
        when={playgroundOrigin}
        fallback={
          <p
            role="alert"
            class="rounded-xl border-2 border-(--status-warn-border) bg-(--status-warn-bg) p-3 text-xs font-bold text-(--status-warn-ink)"
          >
            A prévia isolada exige uma origem separada do aplicativo. Configure{" "}
            <code>VITE_PLAYGROUND_ORIGIN</code> ou inicie o servidor da prévia local.
          </p>
        }
      >
        {(origin) => (
          <iframe
            ref={(el) => {
              iframeRef = el;
              props.onIframeChange?.(el);
            }}
            data-testid="html-preview-iframe"
            title={isCssMode() ? "Prévia isolada do código CSS" : "Prévia isolada do código HTML"}
            src={`${origin()}/sandbox.html`}
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerpolicy="no-referrer"
            class={`${isCssMode() ? "h-72" : "h-64"} w-full rounded-xl border-2 border-(--border-subtle) bg-white`}
          />
        )}
      </Show>

      <Show when={isCssMode() && props.cssFixture}>
        {(fixture) => (
          <details class="rounded-xl border-2 border-(--border-subtle) bg-(--surface-canvas) p-3 text-xs">
            <summary class="cursor-pointer font-extrabold text-(--ink-primary)">
              Ver HTML base usado na prévia
            </summary>
            <div class="mt-2 space-y-2">
              <pre
                tabindex="0"
                role="region"
                aria-label="HTML base usado na prévia"
                class="overflow-x-auto rounded-lg border border-(--border-subtle) bg-[#1e1e2e] p-3 font-mono text-xs text-[#cdd6f4]"
              >
                <code>{fixture().html}</code>
              </pre>
              <Show when={fixture().css}>
                {(fixtureCss) => (
                  <div class="space-y-1">
                    <p class="font-extrabold text-(--ink-muted)">CSS base do exercício:</p>
                    <pre
                      tabindex="0"
                      role="region"
                      aria-label="CSS base do exercício"
                      class="overflow-x-auto rounded-lg border border-(--border-subtle) bg-[#1e1e2e] p-3 font-mono text-xs text-[#cdd6f4]"
                    >
                      <code>{fixtureCss()}</code>
                    </pre>
                  </div>
                )}
              </Show>
            </div>
          </details>
        )}
      </Show>
    </section>
  );
}
