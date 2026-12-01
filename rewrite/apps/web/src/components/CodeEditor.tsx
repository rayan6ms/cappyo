import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { createEffect, onCleanup } from "solid-js";

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  readOnly?: boolean;
}

const editorTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--surface-subtle)",
    color: "var(--ink-primary)",
    borderRadius: "0.75rem",
    border: "1px solid var(--border-subtle)",
    fontSize: "0.9375rem",
    minBlockSize: "11rem",
  },
  "&.cm-focused": {
    outline: "3px solid var(--brand-accent)",
    outlineOffset: "2px",
  },
  ".cm-scroller": {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    lineHeight: "1.55",
    overflowX: "auto",
  },
  ".cm-content": {
    paddingBlock: "0.75rem",
    paddingInline: "0.5rem",
    caretColor: "var(--ink-primary)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--surface-card)",
    color: "var(--ink-muted)",
    borderInlineEnd: "1px solid var(--border-subtle)",
    borderStartStartRadius: "0.75rem",
    borderEndStartRadius: "0.75rem",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in srgb, var(--brand-accent) 8%, transparent)",
  },
});

export default function CodeEditor(props: CodeEditorProps) {
  let hostRef: HTMLDivElement | undefined;
  let view: EditorView | undefined;

  createEffect(
    () => true,
    () => {
      if (!hostRef) {
        return;
      }
      const state = EditorState.create({
        doc: props.value,
        extensions: [
          lineNumbers(),
          drawSelection(),
          highlightActiveLine(),
          bracketMatching(),
          history(),
          javascript(),
          EditorView.lineWrapping,
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          editorTheme,
          EditorView.contentAttributes.of({
            "aria-label": props.ariaLabel,
            spellcheck: "false",
            autocapitalize: "none",
            autocomplete: "off",
          }),
          EditorState.readOnly.of(props.readOnly === true),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              props.onChange(update.state.doc.toString());
            }
          }),
        ],
      });
      view = new EditorView({ state, parent: hostRef });
    },
  );

  createEffect(
    () => props.value,
    (nextValue) => {
      if (!view) {
        return;
      }
      const current = view.state.doc.toString();
      if (current !== nextValue) {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: nextValue },
        });
      }
    },
  );

  onCleanup(() => {
    view?.destroy();
    view = undefined;
  });

  return (
    <div
      ref={(el) => {
        hostRef = el;
      }}
      data-testid="code-editor"
      class="min-w-0"
    />
  );
}
