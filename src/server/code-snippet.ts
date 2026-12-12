/**
 * Draws a code snippet as a self-contained SVG: a card, and one line of
 * highlighted monospace text per line of code, with the font embedded as data.
 * It is drawn here, by the app, so it never goes through sanitise-svg.ts, which
 * would strip the embedded font.
 */
import { readFile } from "node:fs/promises";
import { createHighlighterCore, type HighlighterCore, type ThemedToken } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import {
  isSnippetTheme,
  LANGUAGES,
  MAX_CHARACTERS,
  MAX_LINES,
  type CodeSource,
  type Language,
  type SnippetTheme,
} from "../shared/snippet";
import { StoreError } from "./store";

const THEMES: Record<SnippetTheme, string> = { dark: "github-dark-default", light: "github-light-default" };

const FONT_SIZE = 14;
const LINE_HEIGHT = 21;
/** Where the text sits in its line: the middle of the font's ascent and descent. */
const BASELINE = 15.5;
const PADDING_X = 22;
const PADDING_Y = 16;
const TAB_WIDTH = 4;
/** Longer lines are wrapped, so that one line can't make the picture absurdly wide. */
const WRAP_AT = 120;
/** So that a one-word snippet is still a card. */
const MIN_COLUMNS = 16;

interface Font {
  family: string;
  /** Width of every character, as a fraction of the font size. */
  advance: number;
  woff2: string;
}

let font: Promise<Font> | undefined;
let highlighter: Promise<HighlighterCore> | undefined;

/** The font made by scripts/build-fonts.mjs. */
const loadFont = () => (font ??= readFile("./dist/fonts/snippet-mono.json", "utf8").then(JSON.parse));

const loadHighlighter = () =>
  (highlighter ??= createHighlighterCore({
    themes: [import("@shikijs/themes/github-dark-default"), import("@shikijs/themes/github-light-default")],
    langs: [
      import("@shikijs/langs/shellscript"),
      import("@shikijs/langs/c"),
      import("@shikijs/langs/cpp"),
      import("@shikijs/langs/csharp"),
      import("@shikijs/langs/css"),
      import("@shikijs/langs/diff"),
      import("@shikijs/langs/dockerfile"),
      import("@shikijs/langs/go"),
      import("@shikijs/langs/graphql"),
      import("@shikijs/langs/html"),
      import("@shikijs/langs/java"),
      import("@shikijs/langs/javascript"),
      import("@shikijs/langs/json"),
      import("@shikijs/langs/jsx"),
      import("@shikijs/langs/kotlin"),
      import("@shikijs/langs/markdown"),
      import("@shikijs/langs/php"),
      import("@shikijs/langs/python"),
      import("@shikijs/langs/ruby"),
      import("@shikijs/langs/rust"),
      import("@shikijs/langs/sql"),
      import("@shikijs/langs/swift"),
      import("@shikijs/langs/toml"),
      import("@shikijs/langs/tsx"),
      import("@shikijs/langs/typescript"),
      import("@shikijs/langs/xml"),
      import("@shikijs/langs/yaml"),
    ],
    // Pure JavaScript, so the server bundle needs no WebAssembly file.
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  }));

/** Loads the highlighter ahead of the first snippet, which would otherwise wait a second or two for it. */
export function warmUp() {
  loadHighlighter().catch((error) => console.error(error));
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Tabs become spaces up to the next tab stop, and characters XML can't hold become spaces. */
function tidy(source: string): string {
  return source
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      let out = "";
      for (const character of line.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, " ")) {
        out += character === "\t" ? " ".repeat(TAB_WIDTH - (out.length % TAB_WIDTH)) : character;
      }
      return out;
    })
    .join("\n");
}

/** Checks the request and says what is wrong with it, as the user would put it right. */
export function parseCodeSource(body: unknown): CodeSource {
  const { source, language, theme } = (body ?? {}) as Partial<Record<keyof CodeSource, unknown>>;
  if (typeof source !== "string") throw new StoreError("invalid-content", "A snippet needs its code, in `source`");
  if (!LANGUAGES.some((known) => known.id === language)) {
    throw new StoreError("invalid-content", `There is no language called "${String(language)}"`);
  }
  if (!isSnippetTheme(theme)) throw new StoreError("invalid-content", "The theme is dark or light");
  if (source.length > MAX_CHARACTERS) {
    throw new StoreError("invalid-content", `That's too long for a snippet: at most ${MAX_CHARACTERS.toLocaleString("en")} characters`);
  }
  if (source.split("\n").length > MAX_LINES) {
    throw new StoreError("invalid-content", `That's too long for a snippet: at most ${MAX_LINES} lines`);
  }
  return { source, language: language as Language, theme };
}

/** Splits a line's tokens into rows of at most `WRAP_AT` characters. */
function wrap(tokens: ThemedToken[]): ThemedToken[][] {
  const rows: ThemedToken[][] = [[]];
  let column = 0;
  for (const token of tokens) {
    let rest = token.content;
    while (rest) {
      if (column === WRAP_AT) {
        rows.push([]);
        column = 0;
      }
      const piece = rest.slice(0, WRAP_AT - column);
      rows.at(-1)!.push({ ...token, content: piece });
      column += piece.length;
      rest = rest.slice(piece.length);
    }
  }
  return rows;
}

/** A small hooked arrow in the margin, where a long line carries on. */
const continuation = (y: number, colour: string) =>
  `<path d="M8 ${y - 9}v5h6m-2.5-2.5 2.5 2.5-2.5 2.5" fill="none" stroke="${colour}" stroke-opacity=".5" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`;

/** The snippet's picture, and its size. */
export async function renderCode({ source, language, theme }: CodeSource) {
  const [{ family, advance, woff2 }, shiki] = await Promise.all([loadFont(), loadHighlighter()]);
  const themeName = THEMES[theme];
  const { bg, fg } = shiki.getTheme(themeName);
  const lines =
    language === "plaintext"
      ? tidy(source).split("\n").map((content) => [{ content, offset: 0, color: fg }])
      : shiki.codeToTokensBase(tidy(source), { lang: language === "bash" ? "shellscript" : language, theme: themeName });

  const rows = lines.flatMap((tokens) => wrap(tokens).map((row, index) => ({ row, continued: index > 0 })));
  const columns = Math.max(MIN_COLUMNS, ...rows.map(({ row }) => row.reduce((sum, t) => sum + t.content.length, 0)));
  const width = Math.ceil(PADDING_X * 2 + columns * advance * FONT_SIZE);
  const height = PADDING_Y * 2 + rows.length * LINE_HEIGHT;

  const text = rows.map(({ row, continued }, index) => {
    const y = PADDING_Y + index * LINE_HEIGHT + BASELINE;
    const spans = row
      .map(({ content, color }) =>
        // Spaces need no colour of their own.
        /^ *$/.test(content) ? content : `<tspan fill="${color ?? fg}">${escape(content)}</tspan>`,
      )
      .join("");
    return `${continued ? continuation(y, fg) : ""}<text x="${PADDING_X}" y="${y}">${spans}</text>`;
  });

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    "<style>",
    `@font-face{font-family:"Snippet ${family}";src:url(data:font/woff2;base64,${woff2}) format("woff2")}`,
    // Ligatures off, so that every character is exactly one column wide.
    `text{font-family:"Snippet ${family}",monospace;font-size:${FONT_SIZE}px;white-space:pre;font-variant-ligatures:none;font-feature-settings:"liga" 0,"calt" 0;fill:${fg}}`,
    "</style>",
    `<rect width="${width}" height="${height}" rx="10" fill="${bg}"/>`,
    theme === "light" ? `<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="9.5" fill="none" stroke="#d1d9e0"/>` : "",
    `<g xml:space="preserve">${text.join("")}</g>`,
    "</svg>",
  ].join("");
  return { svg, width, height };
}
