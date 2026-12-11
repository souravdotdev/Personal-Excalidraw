// The Iconify web service: the only thing outside this machine the app contacts.
import type { IconifyJSON } from "@iconify/types";
import type { Icon } from "../shared/protocol";

/** Most icons asked for in one search. */
const SEARCH_LIMIT = 200;
const TIMEOUT = 5000;

/** Set and icon names. Nothing else is put in a URL sent to Iconify. */
const ID = /^[a-z0-9][a-z0-9_-]*:[a-z0-9][a-z0-9_-]*$/;

/** Iconify didn't give a usable answer, most likely because we're offline. */
export class IconifyUnreachable extends Error {
  constructor(cause: unknown) {
    super("Iconify can't be reached. Check your internet connection.", { cause });
  }
}

interface Collection {
  name: string;
  license?: { title?: string; spdx?: string };
}

function iconifyIcon(id: string, collection: Collection | undefined): Icon {
  const [prefix, name] = id.split(":");
  const { title, spdx } = collection?.license ?? {};
  return {
    id,
    kind: "image",
    name: name.split(/[-_]+/).join(" "),
    set: collection?.name ?? prefix,
    category: "iconify",
    iconify: { licence: title ?? spdx ?? "Unknown licence" },
  };
}

export function createIconify(baseUrl: string) {
  async function get<T>(path: string): Promise<T> {
    try {
      const response = await fetch(baseUrl + path, { signal: AbortSignal.timeout(TIMEOUT) });
      if (!response.ok) throw new Error(`Iconify answered ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      throw new IconifyUnreachable(error);
    }
  }

  return {
    /** The set holding one icon, in Iconify's format, or null if there is no such icon. */
    async icon(id: string): Promise<IconifyJSON | null> {
      if (!ID.test(id)) return null;
      const [prefix, name] = id.split(":");
      // An unknown set is answered with a bare 404 instead.
      const set = await get<IconifyJSON | 404>(`/${prefix}.json?icons=${name}`);
      return typeof set === "object" ? set : null;
    },

    /** The icon's name, set and licence, as a search would list it. */
    async describe(id: string): Promise<Icon> {
      const prefix = id.split(":")[0];
      const collections = await get<Record<string, Collection>>(`/collections?${new URLSearchParams({ prefixes: prefix })}`);
      return iconifyIcon(id, collections[prefix]);
    },

    async search(query: string): Promise<Icon[]> {
      const found = await get<{ icons: string[]; collections: Record<string, Collection> }>(
        `/search?${new URLSearchParams({ query, limit: String(SEARCH_LIMIT) })}`,
      );
      return found.icons
        .filter((id) => ID.test(id))
        .map((id) => iconifyIcon(id, found.collections[id.split(":")[0]]));
    },
  };
}

export type Iconify = ReturnType<typeof createIconify>;
