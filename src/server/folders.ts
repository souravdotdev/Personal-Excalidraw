// Which folder the drawings live in, and the folders the user may pick from.
//
// The server can look only inside `root` (the user's home folder, mounted at the
// same path as on the Mac). It reads directory names there, creates folders
// there and keeps one small settings file; it reads and writes drawings only
// through the store of the folder in use.
import { lstat, mkdir, opendir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { DrawingsFolder, FolderListing } from "../shared/protocol";
import { isPlainName } from "../shared/names";
import { createHistory, type History } from "./history";
import { createStore, StoreError, type Store } from "./store";

const SETTINGS_FILE = "settings.json";

/** The longest a folder switch waits for the version kept before it. */
const SWITCH_WAIT_MS = 5000;

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const isErrno = (error: unknown, code: string) => (error as NodeJS.ErrnoException).code === code;

interface Options {
  /** The only part of the disk the picker can see. */
  root: string;
  /** The folder to use when none was chosen, or the chosen one is gone. */
  initial: string;
  /** Where the choice is remembered. */
  settingsDir: string;
  /** Called after the folder in use changed, so open tabs can follow. */
  onChange?: (folder: DrawingsFolder) => void;
}

/**
 * Whether `path` is a folder that can be read. Opened rather than just
 * looked up, because a folder removed on the Mac can linger in the lookups
 * Docker caches, but can't be opened.
 */
async function isDirectory(path: string) {
  try {
    await (await opendir(path)).close();
    return true;
  } catch {
    return false;
  }
}

export async function createFolders({ root: rootOption, initial, settingsDir, onChange }: Options) {
  const root = resolve(rootOption);
  const settingsFile = join(settingsDir, SETTINGS_FILE);

  const invalid = (path: unknown) => new StoreError("invalid-path", `Not a folder you can use: ${String(path)}`);

  /**
   * Checks that `path` is `root` or a place inside it, without following
   * anything, and returns it without a trailing slash. Absolute paths only: no
   * ".." or ".", no doubled slashes, no hidden folders below the root.
   */
  function lexical(path: unknown): string {
    if (typeof path !== "string" || path.length > 4096 || path.includes("\0") || !path.startsWith("/")) {
      throw invalid(path);
    }
    const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
    const inside = clean === root || clean.startsWith(root === "/" ? "/" : root + "/");
    if (!inside) throw invalid(path);
    const below = clean.slice(root.length).split("/").slice(1);
    if (clean !== root && !below.every(isPlainName)) throw invalid(path);
    return clean;
  }

  /**
   * Where `path` really is, after checking that no symlink on the way leads out
   * of the root or into a hidden folder. Like the store's `resolvePath`: what
   * doesn't exist yet can't be a symlink, so the nearest ancestor decides.
   */
  async function resolveInRoot(path: unknown): Promise<{ path: string; real: string }> {
    const checked = lexical(path);
    const realRoot = await realpath(root);
    const segments = checked === root ? [] : checked.slice(root.length + 1).split("/");
    let current = realRoot;
    for (const [index, segment] of segments.entries()) {
      const next = join(current, segment);
      const info = await lstat(next).catch((error) => {
        if (isErrno(error, "ENOENT")) return null;
        throw invalid(path);
      });
      if (info === null) return { path: checked, real: join(current, ...segments.slice(index)) };
      try {
        current = info.isSymbolicLink() ? await realpath(next) : next;
      } catch {
        throw invalid(path); // dangling
      }
      if (current !== realRoot && !current.startsWith(realRoot + sep)) throw invalid(path);
      if (relative(realRoot, current).split(sep).some((s) => s !== "" && !isPlainName(s))) throw invalid(path);
    }
    return { path: checked, real: current };
  }

  async function existingFolder(path: unknown) {
    const found = await resolveInRoot(path);
    if (!(await isDirectory(found.real))) throw new StoreError("not-found", `There is no folder at ${String(path)}`);
    return found;
  }

  /**
   * The drawings folder or, when it is gone, the nearest folder above it, so
   * that there is always somewhere to choose another one from.
   */
  async function nearestFolder() {
    for (let at = path; ; at = dirname(at)) {
      try {
        return await existingFolder(at);
      } catch (error) {
        const gone = error instanceof StoreError && error.code === "not-found";
        if (!gone || at === root) throw error;
      }
    }
  }

  async function readChoice(): Promise<string | undefined> {
    try {
      const chosen = JSON.parse(await readFile(settingsFile, "utf8"))?.drawingsFolder;
      return typeof chosen === "string" ? chosen : undefined;
    } catch {
      return undefined;
    }
  }

  async function remember(path: string) {
    await mkdir(settingsDir, { recursive: true });
    const staged = `${settingsFile}.${process.pid}.tmp`;
    try {
      await writeFile(staged, JSON.stringify({ drawingsFolder: path }) + "\n");
      await rename(staged, settingsFile);
    } finally {
      await rm(staged, { force: true });
    }
  }

  // The folder in use at the start.
  let notice: string | undefined;
  let chosen = await readChoice();
  let path = resolve(initial);
  if (chosen !== undefined) {
    const usable = await existingFolder(chosen).then((found) => found.path, () => undefined);
    if (usable) path = usable;
    else notice = `The folder you chose, ${chosen}, is no longer there, so the app went back to ${path}.`;
  }
  /** The store and the history of a folder, which hears about the store's changes. */
  function openFolder(at: string) {
    const history = createHistory(at);
    // Whatever changed while the app wasn't looking.
    void history.record("Found when the folder was opened");
    return { store: createStore(at, history), history };
  }

  let current = openFolder(path);

  const describe = (): DrawingsFolder => ({ path, name: basename(path) || path, root, ...(notice ? { notice } : {}) });

  /** Always the store of the folder in use: callers can hold on to it across a switch. */
  const store = new Proxy({} as Store, {
    get: (_target, key) => current.store[key as keyof Store],
  });
  /** Always the history of the folder in use. */
  const history = new Proxy({} as History, {
    get: (_target, key) => current.history[key as keyof History],
  });

  return {
    store,
    history,
    describe,

    /** The folders in `requested` or, if none is given, where the drawings are. */
    async list(requested: unknown): Promise<FolderListing> {
      const { path: at, real } = requested === undefined ? await nearestFolder() : await existingFolder(requested);
      const missing = requested === undefined && at !== path ? { missing: path } : {};
      const folders: FolderListing["folders"] = [];
      for (const entry of await readdir(real, { withFileTypes: true })) {
        if (!isPlainName(entry.name)) continue;
        const child = join(at, entry.name);
        if (entry.isSymbolicLink()) {
          // Only a link that stays inside the root, to a folder.
          const found = await resolveInRoot(child).catch(() => null);
          if (!found || !(await isDirectory(found.real))) continue;
        } else if (!entry.isDirectory()) {
          continue;
        }
        folders.push({ name: entry.name, path: child });
      }
      folders.sort((a, b) => byName.compare(a.name, b.name));
      return { path: at, root, parent: at === root ? null : dirname(at), folders, ...missing };
    },

    async create(parent: unknown, name: unknown): Promise<{ path: string }> {
      if (typeof name !== "string" || !isPlainName(name.trim())) {
        throw new StoreError("invalid-path", "A name can't be empty, contain \"/\" or start with a dot.");
      }
      const { path: inside, real } = await existingFolder(parent);
      const made = name.trim();
      try {
        await mkdir(join(real, made));
      } catch (error) {
        if (isErrno(error, "EEXIST")) throw new StoreError("exists", `${made} already exists there`);
        if (isErrno(error, "ENAMETOOLONG") || isErrno(error, "EINVAL")) throw invalid(made);
        throw error;
      }
      return { path: join(inside, made) };
    },

    /** Starts using the folder, and remembers it for the next start. */
    async choose(requested: unknown): Promise<DrawingsFolder> {
      const found = await existingFolder(requested);
      await remember(found.path);
      // Nothing is left waiting in a timer for the folder being left. A slow
      // git holds the switch up for a moment at most: the version is still
      // kept, in that folder's own queue.
      await current.history.record("Kept before switching folders", SWITCH_WAIT_MS);
      path = found.path;
      current = openFolder(path);
      notice = undefined;
      const folder = describe();
      onChange?.(folder);
      return folder;
    },
  };
}

export type Folders = Awaited<ReturnType<typeof createFolders>>;
