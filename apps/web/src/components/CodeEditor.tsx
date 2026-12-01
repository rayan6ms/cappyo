import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, Prec, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { createEffect, onCleanup } from "solid-js";

const cappyoHighlightStyle = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.operatorKeyword],
    color: "#cba6f7",
    fontWeight: "700",
  },
  { tag: [t.tagName, t.angleBracket], color: "#a6e3a1", fontWeight: "700" },
  { tag: [t.attributeName, t.propertyName], color: "#89b4fa" },
  { tag: [t.string, t.attributeValue], color: "#fab387" },
  { tag: [t.number, t.bool, t.atom], color: "#94e2d5" },
  { tag: [t.comment, t.meta], color: "#9399b2", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.definition(t.variableName)], color: "#89dceb" },
]);

interface CodeEditorProps {
  value: string;
  language: string;
  onChange: (value: string) => void;
  onRun?: (() => void) | undefined;
  ariaLabel: string;
  readOnly?: boolean;
}

const editorTheme = EditorView.theme(
  {
    "&": {
      backgroundColor: "#1e1e2e",
      color: "#cdd6f4",
      borderRadius: "0 0 14px 14px",
      fontSize: "0.9375rem",
      minBlockSize: "11rem",
    },
    "&.cm-focused": {
      outline: "3px solid var(--cappy-info-border)",
      outlineOffset: "2px",
    },
    ".cm-scroller": {
      fontFamily: "var(--font-mono)",
      lineHeight: "1.6",
      overflowX: "auto",
    },
    ".cm-content": {
      paddingBlock: "0.875rem",
      paddingInline: "0.625rem",
      caretColor: "#cdd6f4",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "#f5e0dc",
    },
    ".cm-gutters": {
      backgroundColor: "#181825",
      color: "#9399b2",
      borderInlineEnd: "1px solid #313244",
      borderEndStartRadius: "14px",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(137, 180, 250, 0.08)",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#242437",
      color: "#cdd6f4",
    },
    ".cm-selectionBackground, ::selection": {
      backgroundColor: "rgba(124, 58, 237, 0.35) !important",
    },
  },
  { dark: true },
);

async function loadLanguageExtension(language: string): Promise<Extension> {
  const normalized = language.trim().toLowerCase();
  if (normalized === "sql") {
    const mod = await import("@codemirror/lang-sql");
    return mod.sql({ dialect: mod.SQLite });
  }
  if (normalized === "javascript" || normalized === "js") {
    const mod = await import("@codemirror/lang-javascript");
    return mod.javascript();
  }
  if (normalized === "html") {
    const mod = await import("@codemirror/lang-html");
    return mod.html();
  }
  if (normalized === "css") {
    const mod = await import("@codemirror/lang-css");
    return mod.css();
  }
  if (normalized === "python" || normalized === "py") {
    const mod = await import("@codemirror/lang-python");
    return mod.python();
  }
  return [];
}

export default function CodeEditor(props: CodeEditorProps) {
  let hostRef: HTMLDivElement | undefined;
  let view: EditorView | undefined;
  const languageCompartment = new Compartment();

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
          languageCompartment.of([]),
          EditorView.lineWrapping,
          syntaxHighlighting(cappyoHighlightStyle),
          Prec.highest(
            keymap.of([
              {
                key: "Mod-Enter",
                run: () => {
                  if (!props.onRun) {
                    return false;
                  }
                  props.onRun();
                  return true;
                },
              },
            ]),
          ),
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
    () => props.language,
    (language) => {
      let cancelled = false;
      void loadLanguageExtension(language).then((extension) => {
        if (cancelled || !view) {
          return;
        }
        view.dispatch({
          effects: languageCompartment.reconfigure(extension),
        });
      });
      return () => {
        cancelled = true;
      };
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
    <div class="cappy-code-window min-w-0">
      <div class="cappy-code-window-bar">
        <div class="cappy-window-dots" aria-hidden="true">
          <span class="cappy-window-dot bg-[#f38ba8]" />
          <span class="cappy-window-dot bg-[#f9e2af]" />
          <span class="cappy-window-dot bg-[#a6e3a1]" />
        </div>
        <span class="cappy-code-window-lang">{props.language.toUpperCase()}</span>
      </div>
      <div
        ref={(el) => {
          hostRef = el;
        }}
        data-testid="code-editor"
        class="min-w-0"
      />
    </div>
  );
}
