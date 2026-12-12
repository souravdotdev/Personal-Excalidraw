// The icon service: one search over all icon sources.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { IconifyJSON } from "@iconify/types";
import { getIconData, iconToHTML, iconToSVG } from "@iconify/utils";
import type { Icon, IconCategory, IconSearchResult, IconShape } from "../shared/protocol";
import { COMMON_ICONS } from "./common-icons";
import { NICKNAMES } from "./icon-nicknames";
import { IconifyUnreachable, type Iconify } from "./iconify";
import { sanitiseSvg } from "./sanitise-svg";
import type { Store } from "./store";

/** In the order they are offered for browsing. Some lead with their common icons. */
export const CATEGORIES: (IconCategory & { ledByCommon?: boolean })[] = [
  { id: "tech", label: "Tech logos", ledByCommon: true },
  { id: "symbols", label: "Symbols", ledByCommon: true },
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
  // Last, so that a brand's logo beats a symbol that matches equally well.
  { prefix: "tabler", label: "Tabler", category: "symbols" },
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

/** One icon of a set as a standalone SVG file, or null if the set doesn't have it. */
function toSvg(set: IconifyJSON, name: string): string | null {
  const data = getIconData(set, name);
  if (!data) return null;
  const { width = 16, height = 16 } = data;
  const scale = SVG_SIZE / Math.max(width, height);
  const { body, attributes } = iconToSVG(data, {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  });
  return iconToHTML(body, attributes);
}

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

const COMMON_PLACES = new Map(COMMON_ICONS.map((id, place) => [id, place]));

/** Whether browsing opens on the common icons: "All" does, and the categories marked so. */
const leadsWithCommon = (category: string) =>
  !category || CATEGORIES.some(({ id, ledByCommon }) => id === category && ledByCommon);

/** The listed common icons first, in list order; the rest stay as they were. */
function commonFirst(entries: Entry[]): Entry[] {
  const place = ({ icon }: Entry) => COMMON_PLACES.get(icon.id) ?? COMMON_ICONS.length;
  return entries.toSorted((a, b) => place(a) - place(b));
}

export interface IconQuery {
  query: string;
  /** A category id, or "" for all. */
  category: string;
  offset: number;
  limit: number;
  /** Whether Iconify may be asked. Default yes. */
  remote?: boolean;
}

/** An Iconify icon the user has used, as kept in the drawings folder. */
interface KeptIcon {
  icon: Icon;
  svg: string;
}

/** Null for a file that has been damaged. */
function parseKept(file: string): KeptIcon | null {
  try {
    const { icon, svg } = JSON.parse(file);
    // The folder is the user's, so the file may have been changed since we wrote it.
    const safe = sanitiseSvg(svg);
    return typeof icon?.id === "string" && typeof icon.name === "string" && safe ? { icon, svg: safe } : null;
  } catch {
    return null;
  }
}

export function createIcons(dir: string, iconify: Iconify, store: Store) {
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

  async function builtInSvg(id: string): Promise<string | null> {
    const [prefix, name = ""] = id.split(":");
    const { sets } = await catalogue();
    const set = sets.get(prefix);
    return set ? toSvg(set, name) : null;
  }

  async function keptSvg(id: string): Promise<string | null> {
    const file = await store.readIcon(id);
    return file === null ? null : (parseKept(file)?.svg ?? null);
  }

  async function iconifySvg(id: string): Promise<string | null> {
    const set = await iconify.icon(id);
    const svg = set && toSvg(set, id.split(":")[1]);
    return svg ? sanitiseSvg(svg) : null;
  }

  async function keptEntries(): Promise<Entry[]> {
    return (await store.readIcons()).flatMap((file) => {
      const kept = parseKept(file);
      // After all the built-in sets.
      return kept ? [{ icon: kept.icon, words: wordsOf(kept.icon.name), setOrder: SETS.length }] : [];
    });
  }

  return {
    /** The icon as a standalone SVG file, or null if there is no such icon. */
    async svg(id: string, { remote = true } = {}): Promise<string | null> {
      // A shape is made of elements and has no SVG; Iconify needn't be asked.
      if ((await catalogue()).shapes.has(id)) return null;
      return (await builtInSvg(id)) ?? (await keptSvg(id)) ?? (remote ? iconifySvg(id) : null);
    },

    /**
     * Makes sure an icon will still be there without a network, by saving a
     * copy of it if it comes from Iconify. False if there is no such icon.
     */
    async keep(id: string): Promise<boolean> {
      if ((await catalogue()).shapes.has(id)) return true;
      if ((await builtInSvg(id)) !== null || (await keptSvg(id)) !== null) return true;
      const svg = await iconifySvg(id);
      if (svg === null) return false;
      const kept: KeptIcon = { icon: await iconify.describe(id), svg };
      await store.saveIcon(id, JSON.stringify(kept));
      return true;
    },

    /** The shape's elements, or null if there is no such shape. */
    async shape(id: string): Promise<IconShape | null> {
      return (await catalogue()).shapes.get(id) ?? null;
    },

    /** Categories that have icons: a downloaded set may be missing. */
    async categories(): Promise<IconCategory[]> {
      const { entries } = await catalogue();
      const found = CATEGORIES.filter(({ id }) => entries.some((entry) => entry.icon.category === id));
      return found.map(({ id, label }) => ({ id, label }));
    },

    /** Without a query, lists everything, so a category can be browsed. */
    async search({ query, category, offset, limit, remote = true }: IconQuery): Promise<IconSearchResult> {
      const entries = [...(await catalogue()).entries, ...(await keptEntries())];
      const inCategory = category ? entries.filter((entry) => entry.icon.category === category) : entries;
      const typed = wordsOf(query);
      const browsed = leadsWithCommon(category) ? commonFirst(inCategory) : inCategory;
      const found = typed.length ? bestFirst(inCategory, typed) : browsed;
      const local = found.map(({ icon }) => icon);
      const page = (matches: Icon[]) => ({ icons: matches.slice(offset, offset + limit), total: matches.length });

      // Iconify is only for when nothing built in matches. Its icons are in no
      // category, so choosing one rules them out.
      if (!remote || !typed.length || category || found.some((entry) => entry.setOrder < SETS.length)) return page(local);
      try {
        const kept = new Set(local.map((icon) => icon.id));
        const remote = await iconify.search(typed.join(" "));
        return page([...local, ...remote.filter((icon) => !kept.has(icon.id))]);
      } catch (error) {
        if (!(error instanceof IconifyUnreachable)) throw error;
        return { ...page(local), iconifyUnreachable: true };
      }
    },
  };
}

/** What `createIcons` makes. */
export type Icons = ReturnType<typeof createIcons>;
