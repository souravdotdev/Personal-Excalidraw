// The Snippets panel's collection, seen from the page: drawing a saved
// snippet's picture, finding one, and hearing when the collection changes.
import type { SavedSnippet, Snippet } from "../shared/snippet";
import { createSavedSnippet } from "./api";
import { drawCode, drawNote, type SnippetPicture } from "./snippets";

/** Pictures drawn lately, by what they are drawn from. */
const pictures = new Map<string, Promise<SnippetPicture>>();
/** Enough for a full panel, without keeping every picture ever drawn. */
const KEEP = 120;

const keyOf = ({ kind, source, language, theme }: Pick<SavedSnippet, "kind" | "source" | "language" | "theme">) =>
  JSON.stringify([kind, kind === "code" ? language : "", theme, source]);

/** Draws a saved snippet's picture, or gives the one drawn before. */
export function pictureOf(saved: SavedSnippet): Promise<SnippetPicture> {
  const key = keyOf(saved);
  let picture = pictures.get(key);
  if (picture) {
    // The most recently used goes last, so the oldest is dropped first.
    pictures.delete(key);
  } else {
    picture =
      saved.kind === "note"
        ? drawNote({ source: saved.source, theme: saved.theme })
        : drawCode({ source: saved.source, language: saved.language ?? "plaintext", theme: saved.theme });
    // A failure is drawn again next time.
    picture.catch(() => pictures.delete(key));
  }
  pictures.set(key, picture);
  if (pictures.size > KEEP) pictures.delete(pictures.keys().next().value!);
  return picture;
}

/** Remembers a picture just drawn, so that the panel doesn't draw it again. */
export function rememberPicture(saved: Pick<SavedSnippet, "kind" | "source" | "language" | "theme">, picture: SnippetPicture) {
  pictures.set(keyOf(saved), Promise.resolve(picture));
}

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Whether every word of the search is in the snippet's name or in what it says. */
export function matches(saved: SavedSnippet, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fold(`${saved.name}\n${saved.source}`);
  return words.every((word) => text.includes(word));
}

/** A name for a snippet saved from a drawing: its first line, without Markdown marks. */
export function suggestName(snippet: Pick<Snippet, "kind" | "source">): string {
  const line = snippet.source
    .split("\n")
    .map((text) => text.replace(/^[\s#>*+-]+/, "").replace(/[*_`]/g, "").trim())
    .find(Boolean);
  const fallback = snippet.kind === "note" ? "Note" : "Code snippet";
  if (!line) return fallback;
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
}

/** Tells the panel, wherever it is, that the collection changed. */
const changes = new EventTarget();
export const announceChange = () => changes.dispatchEvent(new Event("change"));
export function onChange(listener: () => void) {
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
}

/** Keeps a snippet that is in the drawing in the Snippets panel, as a copy of what it is drawn from. */
export async function saveFromDrawing(snippet: Snippet): Promise<SavedSnippet> {
  const saved = await createSavedSnippet({
    kind: snippet.kind,
    name: suggestName(snippet),
    source: snippet.source,
    ...(snippet.kind === "code" ? { language: snippet.language } : {}),
    theme: snippet.theme,
  });
  announceChange();
  return saved;
}
