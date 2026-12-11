// The Iconify web service: the only thing outside this machine the app contacts.
import type { Icon } from "../shared/protocol";

/** Most icons asked for in one search. */
const SEARCH_LIMIT = 200;
const TIMEOUT = 5000;

/** Set and icon names. Nothing else is put in a URL sent to Iconify. */
const ID = /^[a-z0-9][a-z0-9_-]*:[a-z0-9][a-z0-9_-]*$/;

interface Collection {
  name: string;
  license?: { title?: string; spdx?: string };
}

export function iconifyIcon(id: string, collection: Collection | undefined): Icon {
  const [prefix, name] = id.split(":");
  const { title, spdx } = collection?.license ?? {};
  return {
    id,
    name: name.split(/[-_]+/).join(" "),
    set: collection?.name ?? prefix,
    category: "iconify",
    iconify: { licence: title ?? spdx ?? "Unknown licence" },
  };
}

export function createIconify(baseUrl: string) {
  async function get<T>(path: string): Promise<T> {
    const response = await fetch(baseUrl + path, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`Iconify answered ${response.status}`);
    return response.json() as Promise<T>;
  }

  return {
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
