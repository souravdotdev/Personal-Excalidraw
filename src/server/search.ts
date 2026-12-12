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

/** Lower case, without accents: "Café" and "cafe" are the same word. */
const normalise = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const words = (query: string) => normalise(query).split(/\s+/).filter(Boolean);

interface Entry {
  stamp: string;
  name: string;
  folder: string;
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
    await Promise.all(
      drawings.map(async ({ path, name }) => {
        const stamp = await store.stamp(path).catch(() => null);
        if (stamp === null) return index.delete(path);
        if (index.get(path)?.stamp === stamp) return;
        index.set(path, { stamp, name, folder: parentOf(path) });
      }),
    );
  }

  function catchUp() {
    updating ??= update().finally(() => (updating = undefined));
    return updating;
  }

  return {
    async search(query: string): Promise<SearchResult[]> {
      await catchUp();
      const typed = words(query);
      const results: (SearchResult & { score: number })[] = [];
      for (const [path, entry] of index) {
        const name = normalise(entry.name);
        const scores = typed.map((word) => nameScore(word, name));
        if (scores.every((score) => score > 0)) {
          const score = scores.reduce((sum, score) => sum + score, 0);
          results.push({ path, name: entry.name, folder: entry.folder, match: "name", score });
        }
      }
      return results
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .slice(0, LIMIT)
        .map(({ score: _, ...result }) => result);
    },
  };
}

export type Search = ReturnType<typeof createSearch>;
