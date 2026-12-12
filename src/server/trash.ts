// How the trash is laid out on disk. Part of storage: only `store.ts` uses it,
// and it decides what goes in and where restored items end up.
//
//   <trash>/<id>/meta.json        a TrashEntry without its id
//   <trash>/<id>/payload/<name>   the drawing or folder, under its original name
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import type { TrashEntry } from "../shared/protocol";

type Meta = Omit<TrashEntry, "id">;

/** `dir` is where the entries live. It's created when first needed. */
export function createTrash(dir: string) {
  const metaFile = (id: string) => join(dir, id, "meta.json");
  const payloadOf = (id: string, originalPath: string) => join(dir, id, "payload", basename(originalPath));

  /** The entry, or undefined if there is no complete one with this id. */
  async function get(id: string): Promise<{ entry: TrashEntry; payload: string } | undefined> {
    // An id is a single directory name.
    if (!/^[\w-]+$/.test(id)) return;
    try {
      const meta: Meta = JSON.parse(await readFile(metaFile(id), "utf8"));
      const payload = payloadOf(id, meta.originalPath);
      await lstat(payload);
      return { entry: { id, ...meta }, payload };
    } catch {
      // Gone, or left unfinished by an interrupted change.
      return;
    }
  }

  return {
    get,

    /**
     * Makes a new entry. `fill` must put the file or folder at the path it is
     * given, by moving or copying it there. The metadata is written first, so
     * nothing is ever in the trash without a record of where it came from.
     */
    async add(
      what: Omit<Meta, "trashedAt">,
      fill: (payload: string) => Promise<void>,
    ): Promise<TrashEntry> {
      const id = randomUUID();
      const meta: Meta = { ...what, trashedAt: new Date().toISOString() };
      const payload = payloadOf(id, meta.originalPath);
      await mkdir(join(dir, id, "payload"), { recursive: true });
      try {
        const handle = await open(metaFile(id), "wx");
        try {
          await handle.writeFile(JSON.stringify(meta, null, 2));
          await handle.sync();
        } finally {
          await handle.close();
        }
        await fill(payload);
      } catch (error) {
        await rm(join(dir, id), { recursive: true, force: true });
        throw error;
      }
      return { id, ...meta };
    },

    /** Everything in the trash, newest first. */
    async list(): Promise<TrashEntry[]> {
      const ids = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const found = await Promise.all(ids.map(get));
      return found
        .flatMap((item) => (item ? [item.entry] : []))
        .sort((a, b) => b.trashedAt.localeCompare(a.trashedAt));
    },

    /** Removes everything in the trash directory, entries with no metadata included. */
    async clear(): Promise<void> {
      const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      for (const name of names) await rm(join(dir, name), { recursive: true, force: true });
    },

    /** Removes an entry and whatever it still holds, for good. */
    async remove(id: string): Promise<void> {
      // Without its metadata it is no longer listed, even if the rest of the
      // removal is interrupted.
      await rm(metaFile(id), { force: true });
      await rm(join(dir, id), { recursive: true, force: true });
    },
  };
}
