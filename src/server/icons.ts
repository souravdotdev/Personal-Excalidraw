// The icon service: one search over all icon sources.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { IconifyJSON } from "@iconify/types";
import { getIconData, iconToHTML, iconToSVG } from "@iconify/utils";
import type { Icon, IconCategory, IconSearchResult, IconShape } from "../shared/protocol";
import { NICKNAMES } from "./icon-nicknames";

/** In the order they are offered for browsing. */
const CATEGORIES: IconCategory[] = [
  { id: "tech", label: "Tech logos" },
  { id: "gcp", label: "Google Cloud" },
  { id: "aws", label: "AWS" },
  { id: "azure", label: "Azure" },
  { id: "system-design", label: "System design" },
  { id: "wireframe", label: "Wireframe" },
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
  /** Other names it goes by, as words. */
  aliases?: string[][];
  setOrder: number;
}

/** A hand-drawn shape as written by scripts/build-shapes.mjs to shapes.json. */
interface Shape extends IconShape {
  id: string;
  name: string;
  category: string;
  aliases: string[];
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** How well a name matches the words typed; lower is better, null is no match. */
function rankName(words: string[], query: string[]): number | null {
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

/** How well an icon matches, going by whichever of its names fits best. */
function rank({ words, aliases = [] }: Entry, query: string[]): number | null {
  const scores = [words, ...aliases].map((name) => rankName(name, query)).filter((score) => score !== null);
  return scores.length === 0 ? null : Math.min(...scores);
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
        const icon: Icon = { id: `${prefix}:${name}`, kind: "image", name: words.join(" "), set: label, category };
        entries.push({ icon, words, setOrder });
      }
    }
    const shapes = new Map<string, IconShape>();
    const list: Shape[] = JSON.parse(await readFile(join(dir, "shapes.json"), "utf8"));
    for (const { id, name, category, aliases, elements } of list) {
      shapes.set(id, { elements });
      const set = CATEGORIES.find((c) => c.id === category)!.label;
      // A hand-drawn shape beats a logo that matches equally well.
      const icon: Icon = { id, kind: "elements", name, set, category };
      entries.push({ icon, words: wordsOf(name), aliases: aliases.map(wordsOf), setOrder: -1 });
    }
    return { sets, shapes, entries };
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

    /** The shape's elements, or null if there is no such shape. */
    async shape(id: string): Promise<IconShape | null> {
      return (await catalogue()).shapes.get(id) ?? null;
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
