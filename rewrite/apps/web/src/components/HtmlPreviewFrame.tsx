import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { resolveIsolatedPlaygroundOrigin } from "../runners/playgroundOrigin";

export interface HtmlPreviewFrameProps {
  courseId: string;
  html: string;
  parseMode: "fragment" | "document";
  onIframeChange?: (iframe: HTMLIFrameElement | undefined) => void;
  onReadyChange?: (ready: boolean) => void;
}

function isReadyMessage(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as { type?: unknown }).type === "cappyo:playground-ready"
  );
}

export default function HtmlPreviewFrame(props: HtmlPreviewFrameProps) {
  const playgroundOrigin = resolveIsolatedPlaygroundOrigin();
  const [ready, setReady] = createSignal(false);
  let iframeRef: HTMLIFrameElement | undefined;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;

  function postPreview(courseId: string, parseMode: "fragment" | "document", html: string): void {
    if (!playgroundOrigin || !iframeRef?.contentWindow || !ready()) {
      return;
    }
    iframeRef.contentWindow.postMessage(
      {
        type: "cappyo:html-preview",
        courseId,
        parseMode,
        html,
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
      postPreview(props.courseId, props.parseMode, props.html);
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
      isReady: ready(),
      courseId: props.courseId,
      parseMode: props.parseMode,
      html: props.html,
    }),
    ({ isReady, courseId, parseMode, html }) => {
      if (!isReady) {
        return;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        postPreview(courseId, parseMode, html);
      }, 120);
    },
  );

  return (
    <section
      aria-labelledby="html-preview-heading"
      data-testid="html-preview-section"
      class="space-y-2 rounded-xl border border-(--border-subtle) bg-(--surface-subtle) p-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 id="html-preview-heading" class="text-sm font-semibold text-(--ink-primary)">
          Prévia isolada
        </h4>
        <span class="text-xs text-(--ink-muted)">
          {playgroundOrigin
            ? "Origem separada · rede bloqueada por CSP"
            : "Origem isolada não configurada"}
        </span>
      </div>

      <Show
        when={playgroundOrigin}
        fallback={
          <p
            role="alert"
            class="rounded-lg border border-(--status-warn-border) bg-(--status-warn-bg) p-3 text-xs text-(--status-warn-ink)"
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
            title="Prévia isolada do código HTML"
            src={`${origin()}/sandbox.html`}
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerpolicy="no-referrer"
            class="h-64 w-full rounded-lg border border-(--border-subtle) bg-white"
          />
        )}
      </Show>
    </section>
  );
}
