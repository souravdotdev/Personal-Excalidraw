/**
 * The user's saved Snippets: the ones kept in the Snippets panel. Each is one
 * small JSON file in the hidden app folder of the drawings folder in use, read
 * and written through the store, so it follows a folder switch and never
 * overlaps with a save.
 */
import { randomUUID } from "node:crypto";
import {
  isSnippetTheme,
  LANGUAGES,
  MAX_CHARACTERS,
  MAX_NAME_LENGTH,
  type Language,
  type NewSavedSnippet,
  type SavedSnippet,
  type SavedSnippetChange,
} from "../shared/snippet";
import { StoreError, type Store } from "./store";

const invalid = (message: string) => new StoreError("invalid-content", message);

const isLanguage = (value: unknown): value is Language => LANGUAGES.some((language) => language.id === value);

function checkName(name: unknown): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) throw invalid("A snippet needs a name");
  if (trimmed.length > MAX_NAME_LENGTH) throw invalid(`A snippet's name can't be longer than ${MAX_NAME_LENGTH} characters`);
  return trimmed;
}

function checkSource(source: unknown): string {
  if (typeof source !== "string" || !source.trim()) throw invalid("A snippet can't be empty");
  if (source.length > MAX_CHARACTERS) throw invalid("That snippet is too long to keep");
  return source;
}

function checkTheme(theme: unknown) {
  if (!isSnippetTheme(theme)) throw invalid("A snippet's theme is dark or light");
  return theme;
}

function checkLanguage(language: unknown): Language {
  if (!isLanguage(language)) throw invalid("That language isn't one a snippet can be highlighted as");
  return language;
}

/** A saved snippet as kept in its file, or undefined if the file isn't one. */
function parse(id: string, content: string): SavedSnippet | undefined {
  try {
    const data = JSON.parse(content);
    const kind = data?.kind;
    if (kind !== "code" && kind !== "note") return undefined;
    return {
      id,
      kind,
      name: checkName(data.name),
      source: checkSource(data.source),
      ...(kind === "code" ? { language: checkLanguage(data.language) } : {}),
      theme: checkTheme(data.theme),
      createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date(0).toISOString(),
    };
  } catch {
    return undefined;
  }
}

const toFile = ({ id, kind, name, language, theme, source, createdAt }: SavedSnippet) =>
  JSON.stringify({ id, kind, name, language, theme, source, createdAt }, null, 2) + "\n";

export function createSavedSnippets(store: Store) {
  async function get(id: string): Promise<SavedSnippet> {
    const found = parse(id, await store.readSnippet(id));
    if (!found) throw new StoreError("damaged", "That snippet's file is damaged");
    return found;
  }

  return {
    /** Every saved snippet, newest first. Files that aren't snippets are left out. */
    async list(): Promise<SavedSnippet[]> {
      const files = await store.readSnippets();
      const found = files.map(({ id, content }) => parse(id, content)).filter((snippet) => snippet !== undefined);
      return found.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name));
    },

    async create(body: unknown): Promise<SavedSnippet> {
      const fields = (body ?? {}) as Partial<NewSavedSnippet>;
      const kind = fields.kind;
      if (kind !== "code" && kind !== "note") throw invalid("A snippet is code or a note");
      const snippet: SavedSnippet = {
        id: randomUUID(),
        kind,
        name: checkName(fields.name),
        source: checkSource(fields.source),
        ...(kind === "code" ? { language: checkLanguage(fields.language) } : {}),
        theme: checkTheme(fields.theme),
        createdAt: new Date().toISOString(),
      };
      await store.writeSnippet(snippet.id, toFile(snippet));
      return snippet;
    },

    /** Renames it, or changes what it is drawn from. Drawings that use it keep their copy. */
    async update(id: string, body: unknown): Promise<SavedSnippet> {
      const change = (body ?? {}) as SavedSnippetChange;
      const snippet = await get(id);
      const next: SavedSnippet = {
        ...snippet,
        ...(change.name !== undefined ? { name: checkName(change.name) } : {}),
        ...(change.source !== undefined ? { source: checkSource(change.source) } : {}),
        ...(change.theme !== undefined ? { theme: checkTheme(change.theme) } : {}),
        ...(change.language !== undefined && snippet.kind === "code" ? { language: checkLanguage(change.language) } : {}),
      };
      await store.writeSnippet(id, toFile(next));
      return next;
    },

    remove: (id: string) => store.deleteSnippet(id),
  };
}
