/**
 * A Snippet is an image element whose picture the app drew, and whose
 * `customData.snippet` holds what it was drawn from, so it can be edited again.
 */

/** The languages a code snippet can be highlighted as, in the order the dialog lists them. */
export const LANGUAGES = [
  { id: "plaintext", name: "Plain text" },
  { id: "bash", name: "Bash" },
  { id: "c", name: "C" },
  { id: "cpp", name: "C++" },
  { id: "csharp", name: "C#" },
  { id: "css", name: "CSS" },
  { id: "diff", name: "Diff" },
  { id: "dockerfile", name: "Dockerfile" },
  { id: "go", name: "Go" },
  { id: "graphql", name: "GraphQL" },
  { id: "html", name: "HTML" },
  { id: "java", name: "Java" },
  { id: "javascript", name: "JavaScript" },
  { id: "json", name: "JSON" },
  { id: "jsx", name: "JSX" },
  { id: "kotlin", name: "Kotlin" },
  { id: "markdown", name: "Markdown" },
  { id: "php", name: "PHP" },
  { id: "python", name: "Python" },
  { id: "ruby", name: "Ruby" },
  { id: "rust", name: "Rust" },
  { id: "sql", name: "SQL" },
  { id: "swift", name: "Swift" },
  { id: "toml", name: "TOML" },
  { id: "tsx", name: "TSX" },
  { id: "typescript", name: "TypeScript" },
  { id: "xml", name: "XML" },
  { id: "yaml", name: "YAML" },
] as const;

export type Language = (typeof LANGUAGES)[number]["id"];

export const SNIPPET_THEMES = ["dark", "light"] as const;

export type SnippetTheme = (typeof SNIPPET_THEMES)[number];

export const isSnippetTheme = (value: unknown): value is SnippetTheme => SNIPPET_THEMES.includes(value as SnippetTheme);

/**
 * A dark card is meant to be the colour of the dark canvas. The editor shows
 * the dark canvas by inverting everything, and a card, having had its colours
 * put back first, comes out a little lighter than it was drawn: black comes out
 * as exactly the canvas's colour. So pictures are filled with `picture`, and the
 * dialog's writing surface, which nothing inverts, with `seen`.
 */
export const DARK_CARD = { picture: "#000000", seen: "#121212" } as const;

/** What a code snippet is drawn from. */
export interface CodeSource {
  source: string;
  language: Language;
  theme: SnippetTheme;
}

/** Kept in the image element's `customData.snippet`. */
export interface CodeSnippet extends CodeSource {
  kind: "code";
  /** Bumped if the way snippets are kept ever changes. */
  version: 1;
  /** The picture's own size, before the user scaled it. */
  width: number;
  height: number;
}

/** What a Note is drawn from: Markdown. */
export interface NoteSource {
  source: string;
  theme: SnippetTheme;
}

/** Kept in the image element's `customData.snippet`. */
export interface NoteSnippet extends NoteSource {
  kind: "note";
  version: 1;
  width: number;
  height: number;
}

export type Snippet = CodeSnippet | NoteSnippet;

/** Limits that keep one snippet from swamping a drawing. */
export const MAX_LINES = 1000;
export const MAX_CHARACTERS = 100_000;

/** Body of POST /api/snippets/code. */
export type RenderCodeRequest = CodeSource;

/**
 * A Snippet the user keeps in the Snippets panel, to insert again. Only what it
 * is drawn from is kept: its picture is drawn again when needed.
 */
export interface SavedSnippet {
  id: string;
  kind: Snippet["kind"];
  name: string;
  source: string;
  /** For code only. */
  language?: Language;
  theme: SnippetTheme;
  /** ISO 8601. */
  createdAt: string;
}

/** Body of POST /api/snippets. */
export type NewSavedSnippet = Omit<SavedSnippet, "id" | "createdAt">;

/** Body of PATCH /api/snippets/:id: what changes. The kind never does. */
export type SavedSnippetChange = Partial<Omit<NewSavedSnippet, "kind">>;

export const MAX_NAME_LENGTH = 120;

/** The snippet an element shows, if it is one. */
export function snippetOf(element: { type: string; customData?: Record<string, unknown> } | undefined) {
  const snippet = element?.type === "image" ? element.customData?.snippet : undefined;
  const kept = snippet as Partial<Snippet> | undefined;
  return (kept?.kind === "code" || kept?.kind === "note") && typeof kept.source === "string"
    ? (kept as Snippet)
    : undefined;
}
