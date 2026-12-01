import { Marked } from "marked";
import { createHighlighter, type Highlighter } from "shiki";

const SUPPORTED_LANGS = ["javascript", "sql", "html", "css", "python", "json"] as const;

type SupportedLang = (typeof SUPPORTED_LANGS)[number];

const LANG_ALIASES: Record<string, SupportedLang> = {
  js: "javascript",
  javascript: "javascript",
  sql: "sql",
  html: "html",
  css: "css",
  py: "python",
  python: "python",
  json: "json",
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeLanguage(lang: string | undefined): SupportedLang | "text" {
  if (!lang) {
    return "text";
  }
  const key = lang.trim().toLowerCase();
  return LANG_ALIASES[key] ?? "text";
}

function decoratePre(html: string, lang: string): string {
  const label = lang === "text" ? "Bloco de código" : `Bloco de código em ${lang}`;
  return html.replace(
    "<pre ",
    `<pre role="region" aria-label="${escapeHtml(label)}" tabindex="0" `,
  );
}

export async function createContentHighlighter(): Promise<Highlighter> {
  return createHighlighter({
    themes: ["github-light", "github-dark"],
    langs: [...SUPPORTED_LANGS],
  });
}

export function highlightCodeSnippet(
  highlighter: Highlighter,
  code: string,
  language?: string,
): string {
  const lang = normalizeLanguage(language);
  const rawHtml = highlighter.codeToHtml(code, {
    lang,
    themes: {
      light: "github-light",
      dark: "github-dark",
    },
    defaultColor: false,
  });
  return decoratePre(rawHtml, lang);
}

export function renderLessonMarkdown(markdownSource: string, highlighter: Highlighter): string {
  const instance = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      code({ text, lang }) {
        return `${highlightCodeSnippet(highlighter, text, lang)}\n`;
      },
      heading({ tokens, depth }) {
        // Lesson pages render their own <h1>; keep Markdown headings at <h2> or deeper.
        const level = Math.min(6, Math.max(2, depth));
        return `<h${String(level)}>${this.parser.parseInline(tokens)}</h${String(level)}>\n`;
      },
      html({ text }) {
        return escapeHtml(text);
      },
      link({ href, tokens }) {
        const safeHref = /^https?:\/\/|^\//.test(href) ? href : "#";
        return `<a href="${escapeHtml(safeHref)}">${this.parser.parseInline(tokens)}</a>`;
      },
    },
  });

  const rendered = instance.parse(markdownSource);
  if (typeof rendered !== "string") {
    throw new TypeError("Marked returned async output unexpectedly.");
  }
  return rendered.trim();
}
