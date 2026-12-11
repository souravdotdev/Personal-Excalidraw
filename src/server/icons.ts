// The icon service: one search over all icon sources.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { IconifyJSON } from "@iconify/types";
import { getIconData, iconToHTML, iconToSVG } from "@iconify/utils";
import type { Icon, IconCategory, IconSearchResult } from "../shared/protocol";
import { NICKNAMES } from "./icon-nicknames";

/** In the order they are offered for browsing. */
const CATEGORIES: IconCategory[] = [
  { id: "tech", label: "Tech logos" },
  { id: "gcp", label: "Google Cloud" },
  { id: "aws", label: "AWS" },
  { id: "azure", label: "Azure" },
];

/**
 * The bundled sets, best first: when two icons match equally well, the one from
 * the earlier set is listed first. Each is read from <prefix>.json. An optional
 * set is downloaded while the image is built, and is missing if that failed.
 */
const SETS: { prefix: string; label: string; category: string; optional?: boolean }[] = [
  { prefix: "logos", label: "SVG Logos", category: "tech" },
  { prefix: "devicon", label: "Devicon", category: "tech" },
  { prefix: "simple-icons", label: "Simple Icons", category: "tech" },
  { prefix: "gcp", label: "Google Cloud", category: "gcp" },
  { prefix: "aws", label: "AWS", category: "aws", optional: true },
  { prefix: "azure", label: "Azure", category: "azure", optional: true },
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

/** Length in pixels of the longer side of a served SVG. */
const SVG_SIZE = 256;

/** The entries that match the words typed, or a nickname for them. */
function bestFirst(entries: Entry[], typed: string[]): Entry[] {
  const searches = [typed, ...(NICKNAMES[typed.join("")] ?? []).map(wordsOf)];
  return entries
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
    )
    .map(({ entry }) => entry);
}

export interface IconQuery {
  query: string;
  /** A category id, or "" for all. */
  category: string;
  offset: number;
  limit: number;
}

export function createIcons(dir: string) {
  async function load() {
    const sets = new Map<string, IconifyJSON>();
    const entries: Entry[] = [];
    for (const [setOrder, { prefix, label, category, optional }] of SETS.entries()) {
      const json = await readFile(join(dir, `${prefix}.json`), "utf8").catch((error) => {
        if (optional && error.code === "ENOENT") return null;
        throw error;
      });
      if (json === null) continue;
      const data: IconifyJSON = JSON.parse(json);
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
    /** The icon as a standalone SVG file, or null if there is no such icon. */
    async svg(id: string): Promise<string | null> {
      const [prefix, name = ""] = id.split(":");
      const { sets } = await catalogue();
      const set = sets.get(prefix);
      const data = set && getIconData(set, name);
      if (!data) return null;
      const { width = 16, height = 16 } = data;
      const scale = SVG_SIZE / Math.max(width, height);
      const { body, attributes } = iconToSVG(data, {
        width: Math.round(width * scale),
        height: Math.round(height * scale),
      });
      return iconToHTML(body, attributes);
    },

    /** Categories that have icons: a downloaded set may be missing. */
    async categories(): Promise<IconCategory[]> {
      const { entries } = await catalogue();
      return CATEGORIES.filter(({ id }) => entries.some((entry) => entry.icon.category === id));
    },

    /** Without a query, lists everything, so a category can be browsed. */
    async search({ query, category, offset, limit }: IconQuery): Promise<IconSearchResult> {
      const { entries } = await catalogue();
      const inCategory = category ? entries.filter((entry) => entry.icon.category === category) : entries;
      const typed = wordsOf(query);
      const matches = typed.length ? bestFirst(inCategory, typed) : inCategory;
      return {
        icons: matches.slice(offset, offset + limit).map(({ icon }) => icon),
        total: matches.length,
      };
    },
  };
}
