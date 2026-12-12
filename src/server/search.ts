// Finding drawings by name and by the words inside them, for the quick switcher.
//
// Keeps an index of one drawings folder in memory: each drawing's name and the
// text of its text elements. A drawing is read again only when its file's
// modification time or size changed, which is checked on every search, because
// file events don't cross Docker on macOS. Images are never kept.
import type { SearchResult, TreeNode } from "../shared/protocol";
import type { Store } from "./store";

/** At most this many results are returned. */
const LIMIT = 50;

/** How many drawings are read at the same time while the index catches up. */
const READERS = 8;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Lower case, without accents: "Café" and "cafe" are the same word. */
const normalise = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const words = (query: string) => normalise(query).split(/\s+/).filter(Boolean);

/** How much of a long line is shown either side of the word that matched. */
const BEFORE = 40;
const AFTER = 60;

interface Line {
  text: string;
  normalised: string;
  /** For each character of `normalised`, where it came from in `text`. */
  origins: number[];
}

interface Entry {
  stamp: string;
  name: string;
  folder: string;
  lines: Line[];
  /** Everything there is to match words against: the name and every line. */
  haystack: string;
}

function lineOf(text: string): Line {
  let normalised = "";
  const origins: number[] = [];
  for (let i = 0; i < text.length; ) {
    const char = String.fromCodePoint(text.codePointAt(i)!);
    for (const _ of normalise(char)) origins.push(i);
    normalised += normalise(char);
    i += char.length;
  }
  return { text, normalised, origins };
}

/** The lines of text in a drawing: its text elements that haven't been deleted. */
function linesIn(content: string): Line[] {
  try {
    const { elements } = JSON.parse(content);
    return (elements as { type?: unknown; isDeleted?: unknown; text?: unknown; originalText?: unknown }[])
      .filter((element) => element.type === "text" && !element.isDeleted)
      .flatMap((element) => {
        const text = typeof element.originalText === "string" ? element.originalText : element.text;
        return typeof text === "string" ? text.split(/\r?\n/) : [];
      })
      .map((text) => text.trim())
      .filter(Boolean)
      .map(lineOf);
  } catch {
    return [];
  }
}

/** The first line with one of the words in it, shortened around the hit. */
function excerpt(lines: Line[], typed: string[]): string | undefined {
  for (const word of typed) {
    for (const line of lines) {
      const at = line.normalised.indexOf(word);
      if (at < 0) continue;
      if (line.text.length <= BEFORE + AFTER) return line.text;
      const hit = line.origins[at];
      const start = Math.max(0, hit - BEFORE);
      const end = Math.min(line.text.length, hit + AFTER);
      return `${start > 0 ? "…" : ""}${line.text.slice(start, end).trim()}${end < line.text.length ? "…" : ""}`;
    }
  }
  return undefined;
}

const drawingsIn = (nodes: TreeNode[]): { path: string; name: string }[] =>
  nodes.flatMap((node) => (node.type === "folder" ? drawingsIn(node.children) : [node]));

const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

/** Edits to turn `a` into `b`, a swap of two neighbouring letters counting as one. */
function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
}

/** Whether the letters of `word` appear in `name` in order, starting at the start of one of its words. */
function isSubsequence(word: string, name: string): boolean {
  for (let start = 0; start < name.length; start++) {
    if (name[start] !== word[0] || (start > 0 && /[\p{L}\p{N}]/u.test(name[start - 1]))) continue;
    let at = 1;
    for (let i = start + 1; i < name.length && at < word.length; i++) if (name[i] === word[at]) at++;
    if (at === word.length) return true;
  }
  return false;
}

/** How well one typed word matches a name: 0 for not at all. */
function nameScore(word: string, name: string): number {
  const at = name.indexOf(word);
  if (at === 0 || (at > 0 && !/[\p{L}\p{N}]/u.test(name[at - 1]))) return 4;
  if (at > 0) return 3;
  if (isSubsequence(word, name)) return 2;
  // A typo: close to one of the name's words, or to a stretch of it as long as the word.
  const allowed = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (allowed === 0) return 0;
  const candidates = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (let i = 0; i + word.length <= name.length; i++) candidates.push(name.slice(i, i + word.length));
  return candidates.some((candidate) => distance(word, candidate) <= allowed) ? 1 : 0;
}

export function createSearch(store: Store) {
  const index = new Map<string, Entry>();
  /** Settles when the index has caught up with the folder; searches share one catch-up. */
  let updating: Promise<void> | undefined;

  async function update() {
    const drawings = drawingsIn(await store.tree());
    const present = new Set(drawings.map((drawing) => drawing.path));
    for (const path of index.keys()) if (!present.has(path)) index.delete(path);
    // A few at a time, so that a folder of large drawings isn't all in memory at once.
    const waiting = [...drawings];
    const worker = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) await refresh(next.path, next.name);
    };
    await Promise.all(Array.from({ length: READERS }, worker));
  }

  async function refresh(path: string, name: string) {
    const stamp = await store.stamp(path).catch(() => null);
    if (stamp === null) return index.delete(path);
    if (index.get(path)?.stamp === stamp) return;
    // Read after the stamp: if it changes in between, the next search reads it again.
    // A damaged drawing can still be found by its name.
    const content = await store.read(path).then((read) => read.content, () => "");
    const lines = linesIn(content);
    const haystack = [normalise(name), ...lines.map((line) => line.normalised)].join("\n");
    index.set(path, { stamp, name, folder: parentOf(path), lines, haystack });
  }

  function catchUp() {
    updating ??= update().finally(() => (updating = undefined));
    return updating;
  }

  return {
    async search(query: string): Promise<SearchResult[]> {
      await catchUp();
      const typed = words(query);
      const byName: (SearchResult & { score: number })[] = [];
      const byContent: SearchResult[] = [];
      for (const [path, entry] of index) {
        const found = { path, name: entry.name, folder: entry.folder };
        const scores = typed.map((word) => nameScore(word, normalise(entry.name)));
        if (scores.every((score) => score > 0)) {
          byName.push({ ...found, match: "name", score: scores.reduce((sum, score) => sum + score, 0) });
        } else if (typed.every((word) => entry.haystack.includes(word))) {
          byContent.push({ ...found, match: "content", excerpt: excerpt(entry.lines, typed) });
        }
      }
      const alphabetically = (a: SearchResult, b: SearchResult) => collator.compare(a.name, b.name) || collator.compare(a.path, b.path);
      byName.sort((a, b) => b.score - a.score || alphabetically(a, b));
      byContent.sort(alphabetically);
      return [...byName.map(({ score: _, ...result }) => result), ...byContent].slice(0, LIMIT);
    },
  };
}

export type Search = ReturnType<typeof createSearch>;
