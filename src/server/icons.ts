// The icon service: one search over all icon sources.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { IconifyJSON } from "@iconify/types";
import type { Icon, IconSearchResult } from "../shared/protocol";
import { NICKNAMES } from "./icon-nicknames";

/**
 * The bundled sets, best first: when two icons match equally well, the one from
 * the earlier set is listed first. Each is read from <prefix>.json.
 */
const SETS = [
  { prefix: "logos", label: "SVG Logos", category: "tech" },
  { prefix: "devicon", label: "Devicon", category: "tech" },
  { prefix: "simple-icons", label: "Simple Icons", category: "tech" },
  { prefix: "gcp", label: "Google Cloud", category: "gcp" },
];

interface Entry {
  icon: Icon;
  /** The name's words, e.g. ["google", "cloud", "run"]. */
  words: string[];
  setOrder: number;
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** How well an icon matches the words typed; lower is better, null is no match. */
function rank({ words }: Entry, query: string[]): number | null {
  const name = words.join("");
  const typed = query.join("");
  // "x-icon" is the symbol of x without its wordmark, which suits a diagram best.
  const isSymbol = words.at(-1) === "icon";
  if (isSymbol && words.slice(0, -1).join("") === typed) return 0;
  if (name === typed) return 1;
  if (name.startsWith(typed)) return 2;
  if (words.some((_, i) => words.slice(i).join("").startsWith(typed))) return 3;
  // Anywhere inside a word would match far too much for one or two letters.
  if (typed.length > 2 && name.includes(typed)) return 4;
  if (query.length > 1 && query.every((word) => name.includes(word))) return 5;
  return null;
}

export function createIcons(dir: string) {
  async function load() {
    const sets = new Map<string, IconifyJSON>();
    const entries: Entry[] = [];
    for (const [setOrder, { prefix, label, category }] of SETS.entries()) {
      const data: IconifyJSON = JSON.parse(await readFile(join(dir, `${prefix}.json`), "utf8"));
      sets.set(prefix, data);
      for (const [name, { hidden }] of Object.entries(data.icons)) {
        // Hidden icons were withdrawn from their set.
        if (hidden) continue;
        const words = wordsOf(name);
        const icon = { id: `${prefix}:${name}`, name: words.join(" "), set: label, category };
        entries.push({ icon, words, setOrder });
      }
    }
    return { sets, entries };
  }

  // Read once, on first use.
  let loaded: ReturnType<typeof load> | undefined;
  const catalogue = () => (loaded ??= load());

  return {
    async search({ query, offset, limit }: { query: string; offset: number; limit: number }): Promise<IconSearchResult> {
      const { entries } = await catalogue();
      const typed = wordsOf(query);
      const searches = [typed, ...(NICKNAMES[typed.join("")] ?? []).map(wordsOf)];
      const matches = entries
        .flatMap((entry) => {
          const scores = searches.map((words) => rank(entry, words)).filter((score) => score !== null);
          return scores.length === 0 ? [] : [{ entry, score: Math.min(...scores) }];
        })
        .sort(
          (a, b) =>
            // The symbol and the plain name count as equally close, so sets stay in order.
            Math.max(a.score, 1) - Math.max(b.score, 1) ||
            a.entry.setOrder - b.entry.setOrder ||
            a.score - b.score ||
            a.entry.icon.name.length - b.entry.icon.name.length ||
            a.entry.icon.name.localeCompare(b.entry.icon.name),
        );
      return {
        icons: matches.slice(offset, offset + limit).map(({ entry }) => entry.icon),
        total: matches.length,
      };
    },
  };
}
