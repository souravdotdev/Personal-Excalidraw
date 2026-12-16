// The only code that touches the drawings folder.
import { createHash, randomUUID } from "node:crypto";
import {
  constants,
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  opendir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
} from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import { isPlainName } from "../shared/names";
import {
  DRAWING_EXTENSION,
  type ErrorCode,
  type ExportedFile,
  type ExportFormat,
  type TrashEntry,
  type TreeNode,
} from "../shared/protocol";
import { createTrash } from "./trash";

/** The app's own hidden directory inside the drawings folder. */
export const APP_DIR = ".excalidraw-app";
/** The user's own saved shapes, inside it. */
const LIBRARY_FILE = "library.excalidrawlib";
/** The user's saved Snippets, one file each, inside it. */
const SNIPPETS_DIR = "snippets";
/** A saved snippet's id: a UUID, so that it can only name a file in that folder. */
const SNIPPET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class StoreError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** How long after Claude's last edit a drawing nobody has touched needs no new pre-edit copy. */
const EDIT_COPY_WINDOW_MS = Number(process.env.EDIT_COPY_WINDOW_MS ?? 10 * 60_000);

/** Set by tests, to behave as on a disk that can't make hard links. */
const SIMULATE_NO_HARD_LINKS = process.env.SIMULATE_NO_HARD_LINKS === "1";

/** Set by tests, to behave as if the disk refused to write the export of this format. */
const SIMULATE_EXPORT_FAILURE = process.env.SIMULATE_EXPORT_FAILURE;

/** What link() fails with on a disk without hard links (FAT, exFAT, some network shares). */
const NO_HARD_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EXDEV", "EACCES"]);

const hashOf = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");

const isErrno = (error: unknown, code: string) => (error as NodeJS.ErrnoException).code === code;

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * Strict about what the editor would otherwise drop silently: opening such a
 * file and saving it would lose data.
 */
function isDrawing(content: string): boolean {
  try {
    const data = JSON.parse(content);
    return (
      data?.type === "excalidraw" &&
      Array.isArray(data.elements) &&
      data.elements.every(
        (element: { id?: unknown; type?: unknown } | null) =>
          typeof element?.id === "string" && typeof element.type === "string",
      )
    );
  } catch {
    return false;
  }
}

function isLibrary(content: string): boolean {
  try {
    const data = JSON.parse(content);
    return (
      data?.type === "excalidrawlib" &&
      Array.isArray(data.libraryItems) &&
      data.libraryItems.every(
        (item: { id?: unknown; elements?: unknown } | null) =>
          typeof item?.id === "string" && Array.isArray(item.elements),
      )
    );
  } catch {
    return false;
  }
}

/** What the store tells the folder's history about. */
export interface HistoryEvents {
  /** A drawing was saved or created. */
  changed(): void;
  /**
   * Keeps a version now, if anything changed. Called before and after a rename,
   * move, trash or restore, so that the history shows each cleanly. Never fails.
   * With `waitMs`, settles after that long at the latest.
   */
  record(message: string, waitMs?: number): Promise<void>;
}

/** The longest a rename, move, trash or restore waits for the version kept before it, and for the one after. */
const VERSION_WAIT_MS = 5000;

export function createStore(root: string, history?: HistoryEvents) {
  const trash = createTrash(join(root, APP_DIR, "trash"));

  /**
   * The real path of the drawings folder. Opened rather than just looked up,
   * because a folder removed on the Mac can linger in the lookups Docker caches.
   */
  async function findRoot(): Promise<string> {
    try {
      await (await opendir(root)).close();
      return await realpath(root);
    } catch (error) {
      if (!isErrno(error, "ENOENT") && !isErrno(error, "ENOTDIR")) throw error;
      throw new StoreError(
        "no-drawings-folder",
        `Your drawings folder, ${root}, is no longer there. Put it back, or choose another one.`,
      );
    }
  }

  /** Settles when the last change queued so far is done. */
  let queue: Promise<unknown> = Promise.resolve();

  /**
   * Runs changes to the drawings folder one at a time, so that a save can't
   * interleave with a move of the same file or of a folder above it.
   */
  function serialised<T>(change: () => Promise<T>): Promise<T> {
    const result = queue.then(change);
    queue = result.catch(() => {});
    return result;
  }

  /**
   * Runs a change to the drawings folder with a version kept just before it and
   * just after. Git never runs inside the store's queue, so a save never waits
   * on it. The change itself waits a little for each version, and goes on
   * without it when git is slow: the version is then kept later, in the
   * history's own queue.
   */
  async function recorded<T>(message: string, change: () => Promise<T>): Promise<T> {
    await history?.record("Edited", VERSION_WAIT_MS);
    const result = await serialised(change);
    await history?.record(message, VERSION_WAIT_MS);
    return result;
  }

  /**
   * Turns a path relative to the drawings folder into an absolute one. Rejects
   * absolute paths, parent traversal, hidden segments and symlinks that leave
   * the folder.
   */
  async function resolvePath(path: string): Promise<string> {
    const invalid = () => new StoreError("invalid-path", `Not a path in the drawings folder: ${path}`);
    const segments = path.split("/");
    // An empty segment means an absolute path or a doubled slash; a leading dot
    // covers ".", ".." and hidden names.
    if (!segments.every(isPlainName)) throw invalid();

    const realRoot = await findRoot();
    let current = realRoot;
    for (const [index, segment] of segments.entries()) {
      const next = join(current, segment);
      try {
        const info = await lstat(next);
        current = info.isSymbolicLink() ? await realpath(next) : next;
      } catch (error) {
        if (!isErrno(error, "ENOENT")) throw invalid();
        // Nothing further exists, so nothing further can be a symlink. A
        // dangling symlink also lands here.
        if (await lstat(next).catch(() => null)) throw invalid();
        return join(current, ...segments.slice(index));
      }
      if (!current.startsWith(realRoot + sep)) throw invalid();
      // A symlink must not be a way into a hidden folder either.
      if (relative(realRoot, current).split(sep).some((s) => !isPlainName(s))) throw invalid();
    }
    return current;
  }

  /**
   * The folders and drawings in a folder, folders first. `ancestors` are the
   * real paths down to it, so that a symlink can't make the tree endless.
   */
  async function listFolder(
    dir: string,
    prefix: string,
    ancestors: string[],
    /** Gets the real file of each drawing found, by its path. */
    files?: Map<string, string>,
  ): Promise<TreeNode[]> {
    const nodes: TreeNode[] = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const path = prefix + entry.name;
      let real = join(dir, entry.name);
      let info: { isDirectory(): boolean; isFile(): boolean } = entry;
      if (entry.isSymbolicLink()) {
        try {
          real = await resolvePath(path);
          info = await stat(real);
        } catch {
          continue; // dangling, or leads somewhere off limits
        }
      }
      if (info.isDirectory()) {
        if (ancestors.includes(real)) continue;
        const children = await listFolder(real, `${path}/`, [...ancestors, real], files);
        nodes.push({ type: "folder", name: entry.name, path, children });
      } else if (info.isFile() && entry.name.endsWith(DRAWING_EXTENSION)) {
        nodes.push({ type: "drawing", name: entry.name.slice(0, -DRAWING_EXTENSION.length), path });
        files?.set(path, real);
      }
    }
    const rank = (node: TreeNode) => (node.type === "folder" ? 0 : 1);
    return nodes.sort((a, b) => rank(a) - rank(b) || byName.compare(a.name, b.name));
  }

  async function resolveDrawing(path: string): Promise<string> {
    if (!path.endsWith(DRAWING_EXTENSION)) {
      throw new StoreError("invalid-path", `A drawing's name ends in ${DRAWING_EXTENSION}`);
    }
    return resolvePath(path);
  }

  async function readBytes(file: string, path: string): Promise<Buffer> {
    try {
      return await readFile(file);
    } catch (error) {
      if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `No drawing at ${path}`);
      throw error;
    }
  }

  /** What each drawing looked like after Claude's last edit of it, and when. */
  const claudeEdits = new Map<string, { hash: string; at: number }>();

  /**
   * Like `resolvePath`, but if the last segment is a symlink, gives the link
   * itself: moving it must not move what it points to.
   */
  async function resolveEntry(path: string): Promise<string> {
    await resolvePath(path);
    const slash = path.lastIndexOf("/");
    const parent = slash < 0 ? await findRoot() : await resolvePath(path.slice(0, slash));
    return join(parent, path.slice(slash + 1));
  }

  /**
   * Whether the two names differ in capitals only and name at most one entry,
   * as on a Mac's disk, where the target then seems to exist already.
   */
  async function isRecasing(source: string, target: string): Promise<boolean> {
    if (dirname(source) !== dirname(target)) return false;
    if (basename(source).toLowerCase() !== basename(target).toLowerCase()) return false;
    return !(await readdir(dirname(target))).includes(basename(target));
  }

  /**
   * Makes `target` a copy of the file `source`, failing with EEXIST if `target`
   * exists, whatever it is. A hard link does it in one step; where the disk has
   * none, a copy that must create the file is the same guarantee.
   */
  async function addWithoutOverwriting(source: string, target: string) {
    try {
      if (SIMULATE_NO_HARD_LINKS) throw Object.assign(new Error("link not permitted"), { code: "EPERM" });
      return await link(source, target);
    } catch (error) {
      if (!NO_HARD_LINKS.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
    try {
      await copyFile(source, target, constants.COPYFILE_EXCL);
      const handle = await open(target, "r+");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    } catch (error) {
      // EEXIST means the target isn't ours; anything else may have left half a file.
      if (!isErrno(error, "EEXIST")) await rm(target, { force: true });
      throw error;
    }
  }

  /** Moves a file or folder to a path where there is nothing yet. */
  async function moveWithoutOverwriting(source: string, target: string, isDirectory: boolean) {
    if (await isRecasing(source, target)) {
      // Through Docker, renaming straight to the new capitals does nothing, so
      // go by way of another name. A visible one, in case this is interrupted.
      const between = join(dirname(source), `renaming-${randomUUID().slice(0, 8)}-${basename(target)}`);
      await rename(source, between);
      return rename(between, target);
    }
    if (!isDirectory) {
      await addWithoutOverwriting(source, target);
      return unlink(source);
    }
    // rename would replace an empty folder, so claim the name first: mkdir
    // fails if anything is there.
    await mkdir(target);
    try {
      await rename(source, target);
    } catch (error) {
      await rmdir(target);
      throw error;
    }
  }

  /** What is at a path returned by `resolveEntry`, which `path` names. */
  async function inspect(entry: string, path: string) {
    const info = await lstat(entry).catch((error) => {
      if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `Nothing at ${path}`);
      throw error;
    });
    // A symlink counts as what it points to, but is moved as what it is.
    const isFolder = info.isSymbolicLink() ? (await stat(entry)).isDirectory() : info.isDirectory();
    return { isFolder, isDirectory: info.isDirectory() };
  }

  /**
   * The folder an item from the trash goes back into, recreating whatever of it
   * is missing. `parent` is relative to the drawings folder.
   */
  async function recreateFolder(parent: string): Promise<string> {
    if (parent === "") return findRoot();
    try {
      const folder = await resolvePath(parent);
      await mkdir(folder, { recursive: true });
      return folder;
    } catch (error) {
      // A file where a folder should be makes either step fail.
      console.error(error);
      throw new StoreError("exists", `Can't recreate the folder ${parent}: something else is in the way`);
    }
  }

  async function findInTrash(id: string) {
    const found = await trash.get(id);
    if (!found) throw new StoreError("not-found", "That isn't in the trash any more");
    return found;
  }

  /** Writes the content to a staging file and flushes it to disk. */
  async function stage(content: string | Buffer): Promise<string> {
    const dir = join(root, APP_DIR, "tmp");
    await mkdir(dir, { recursive: true });
    const file = join(dir, randomUUID());
    const handle = await open(file, "wx");
    try {
      await handle.writeFile(content);
      await handle.sync();
    } catch (error) {
      await rm(file, { force: true });
      throw error;
    } finally {
      await handle.close();
    }
    return file;
  }

  async function syncDirectory(dir: string) {
    const handle = await open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  const iconDir = join(root, APP_DIR, "icons");
  /** Encoded, so an id can't name a file anywhere else. */
  const iconFile = (id: string) => join(iconDir, `${encodeURIComponent(id)}.json`);

  function assertValid(content: string) {
    if (!isDrawing(content)) throw new StoreError("invalid-content", "That isn't an Excalidraw drawing");
  }

  const libraryFile = () => join(root, APP_DIR, LIBRARY_FILE);

  const snippetDir = join(root, APP_DIR, SNIPPETS_DIR);
  function snippetFile(id: string) {
    if (!SNIPPET_ID.test(id)) throw new StoreError("not-found", "There's no saved snippet with that id");
    return join(snippetDir, `${id}.json`);
  }

  return {
    /** Keeps a copy of an icon, replacing any earlier one. */
    async saveIcon(id: string, content: string): Promise<void> {
      return serialised(async () => {
        await mkdir(iconDir, { recursive: true });
        const staged = await stage(content);
        try {
          await rename(staged, iconFile(id));
        } finally {
          await rm(staged, { force: true });
        }
        await syncDirectory(iconDir);
      });
    },

    /** The kept copy of an icon, or null if there is none. */
    async readIcon(id: string): Promise<string | null> {
      try {
        return await readFile(iconFile(id), "utf8");
      } catch (error) {
        if (isErrno(error, "ENOENT") || isErrno(error, "ENAMETOOLONG")) return null;
        throw error;
      }
    },

    /** Every kept icon. */
    async readIcons(): Promise<string[]> {
      const names = await readdir(iconDir).catch((error) => {
        if (isErrno(error, "ENOENT")) return [];
        throw error;
      });
      const files = names.filter((name) => name.endsWith(".json")).sort();
      return Promise.all(files.map((name) => readFile(join(iconDir, name), "utf8")));
    },

    /** The library file's content, or null if nothing was ever saved to it. */
    async readLibrary(): Promise<string | null> {
      let content: string;
      try {
        content = await readFile(libraryFile(), "utf8");
      } catch (error) {
        if (isErrno(error, "ENOENT")) return null;
        throw error;
      }
      // Failing here keeps the app from replacing a file it couldn't read.
      if (!isLibrary(content)) throw new StoreError("damaged", "The library file is damaged");
      return content;
    },

    async saveLibrary(content: string): Promise<void> {
      if (!isLibrary(content)) throw new StoreError("invalid-content", "That isn't an Excalidraw library");
      return serialised(async () => {
        const staged = await stage(content);
        try {
          await rename(staged, libraryFile());
        } finally {
          await rm(staged, { force: true });
        }
        await syncDirectory(dirname(libraryFile()));
      });
    },

    /** The content of every saved snippet's file, by its id. */
    async readSnippets(): Promise<{ id: string; content: string }[]> {
      const names = await readdir(snippetDir).catch((error) => {
        if (isErrno(error, "ENOENT")) return [];
        throw error;
      });
      const ids = names.map((name) => name.replace(/\.json$/, "")).filter((id) => SNIPPET_ID.test(id));
      const read = await Promise.all(
        ids.map(async (id) => ({ id, content: await readFile(snippetFile(id), "utf8").catch(() => null) })),
      );
      return read.filter((file): file is { id: string; content: string } => file.content !== null);
    },

    /** The content of one saved snippet's file. */
    async readSnippet(id: string): Promise<string> {
      try {
        return await readFile(snippetFile(id), "utf8");
      } catch (error) {
        if (isErrno(error, "ENOENT")) throw new StoreError("not-found", "That snippet isn't saved any more");
        throw error;
      }
    },

    /** Writes a saved snippet's file, replacing any earlier one, in one step. */
    async writeSnippet(id: string, content: string): Promise<void> {
      const file = snippetFile(id);
      return serialised(async () => {
        await mkdir(snippetDir, { recursive: true });
        const staged = await stage(content);
        try {
          await rename(staged, file);
        } finally {
          await rm(staged, { force: true });
        }
        await syncDirectory(snippetDir);
      });
    },

    async deleteSnippet(id: string): Promise<void> {
      const file = snippetFile(id);
      return serialised(async () => {
        try {
          await unlink(file);
        } catch (error) {
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", "That snippet isn't saved any more");
          throw error;
        }
      });
    },

    /** Everything the user can see in the drawings folder. */
    async tree(): Promise<TreeNode[]> {
      const realRoot = await findRoot();
      return listFolder(realRoot, "", [realRoot]);
    },

    /**
     * Every drawing the user can see, with a stamp that changes whenever its
     * file is written: its modification time and size. One that vanishes
     * meanwhile is left out.
     */
    async drawingStamps(): Promise<{ path: string; name: string; stamp: string }[]> {
      const realRoot = await findRoot();
      const files = new Map<string, string>();
      await listFolder(realRoot, "", [realRoot], files);
      const stamped = await Promise.all(
        [...files].map(async ([path, file]) => {
          const info = await stat(file).catch(() => null);
          if (!info) return null;
          return { path, name: basename(path, DRAWING_EXTENSION), stamp: `${info.mtimeMs}:${info.size}` };
        }),
      );
      return stamped.filter((drawing) => drawing !== null);
    },

    async read(path: string): Promise<{ content: string; hash: string }> {
      const bytes = await readBytes(await resolveDrawing(path), path);
      const content = bytes.toString("utf8");
      // No hash is handed out for a damaged file, so it can't be saved over.
      if (!isDrawing(content)) {
        throw new StoreError("damaged", `${path} is damaged or isn't an Excalidraw drawing`);
      }
      return { content, hash: hashOf(bytes) };
    },

    /**
     * Replaces an existing drawing in one step: readers see the old file or the
     * new one. `baseHash` is the hash of the version the content was based on;
     * if the file no longer has it, nothing is written.
     */
    async save(path: string, content: string, baseHash: string): Promise<{ hash: string }> {
      assertValid(content);
      const file = await resolveDrawing(path);
      return serialised(async () => {
        const hash = hashOf(content);
        const current = hashOf(await readBytes(file, path));
        // Already there: a retry of a save whose response never arrived.
        if (current === hash) return { hash };
        if (current !== baseHash) {
          throw new StoreError("stale", `${path} changed since it was loaded`);
        }
        const staged = await stage(content);
        try {
          await rename(staged, file);
        } finally {
          await rm(staged, { force: true });
        }
        await syncDirectory(dirname(file));
        history?.changed();
        return { hash };
      });
    },

    /** Creates a folder inside an existing one. */
    async createFolder(path: string): Promise<void> {
      const folder = await resolvePath(path);
      return serialised(async () => {
        try {
          await mkdir(folder);
        } catch (error) {
          if (isErrno(error, "EEXIST")) throw new StoreError("exists", `${path} already exists`);
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `No folder for ${path}`);
          throw error;
        }
        await syncDirectory(dirname(folder));
      });
    },

    /** Renames or moves a drawing or a folder. Never overwrites. */
    async move(from: string, to: string): Promise<void> {
      const source = await resolveEntry(from);
      const target = await resolveEntry(to);
      return recorded(`Moved ${from} to ${to}`, async () => {
        const { isFolder, isDirectory } = await inspect(source, from);
        if (!isFolder && !(from.endsWith(DRAWING_EXTENSION) && to.endsWith(DRAWING_EXTENSION))) {
          throw new StoreError("invalid-path", `A drawing's name ends in ${DRAWING_EXTENSION}`);
        }
        if (source === target) return;
        if (target.startsWith(source + sep)) {
          throw new StoreError("invalid-path", "A folder can't be moved into itself");
        }
        try {
          await moveWithoutOverwriting(source, target, isDirectory);
        } catch (error) {
          if (isErrno(error, "EEXIST")) throw new StoreError("exists", `${to} already exists`);
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `No folder for ${to}`);
          throw error;
        }
        await syncDirectory(dirname(target));
        if (dirname(source) !== dirname(target)) await syncDirectory(dirname(source));
      });
    },

    /** Moves a drawing or a folder, with everything in it, to the trash. */
    async moveToTrash(path: string): Promise<TrashEntry> {
      const source = await resolveEntry(path);
      return recorded(`Moved ${path} to the trash`, async () => {
        const { isFolder } = await inspect(source, path);
        if (!isFolder && !path.endsWith(DRAWING_EXTENSION)) {
          throw new StoreError("invalid-path", "Only drawings and folders go to the trash");
        }
        const kind = isFolder ? "folder" : "drawing";
        const entry = await trash.add({ originalPath: path, kind, reason: "deleted" }, (payload) =>
          rename(source, payload),
        );
        await syncDirectory(dirname(source));
        return entry;
      });
    },

    /**
     * Puts a copy of the drawing, as it is on disk now, in the trash, so that
     * Claude's edit can be gone back on. Throws if the copy can't be made. No
     * copy is made if the drawing is as Claude's last edit left it and that was
     * recently: a run of edits leaves one copy, from before the first.
     */
    async copyBeforeEdit(path: string): Promise<{ copied: boolean }> {
      const file = await resolveDrawing(path);
      return serialised(async () => {
        const bytes = await readBytes(file, path);
        const last = claudeEdits.get(path);
        if (last && last.hash === hashOf(bytes) && Date.now() - last.at < EDIT_COPY_WINDOW_MS) {
          return { copied: false };
        }
        await trash.add({ originalPath: path, kind: "drawing", reason: "before-ai-edit" }, async (payload) =>
          rename(await stage(bytes.toString("utf8")), payload),
        );
        return { copied: true };
      });
    },

    /** Remembers the drawing as Claude's edit left it: `hash` is of the content the tab saved. */
    noteClaudeEdit(path: string, hash: string): void {
      claudeEdits.set(path, { hash, at: Date.now() });
    },

    listTrash: () => trash.list(),

    /**
     * Puts an item from the trash back where it was. Never overwrites: if its
     * name is taken it gets a new one. Returns where it ended up.
     */
    async restore(id: string): Promise<{ path: string }> {
      return recorded("Restored from the trash", async () => {
        const { entry, payload } = await findInTrash(id);

        const slash = entry.originalPath.lastIndexOf("/");
        const parent = entry.originalPath.slice(0, Math.max(slash, 0));
        const name = entry.originalPath.slice(slash + 1);
        const folder = await recreateFolder(parent);
        const extension = entry.kind === "drawing" ? DRAWING_EXTENSION : "";
        const stem = name.slice(0, name.length - extension.length);
        const isDirectory = (await lstat(payload)).isDirectory();

        for (let attempt = 0; ; attempt++) {
          const suffix = attempt === 0 ? "" : attempt === 1 ? " (restored)" : ` (restored ${attempt})`;
          const candidate = stem + suffix + extension;
          try {
            await moveWithoutOverwriting(payload, join(folder, candidate), isDirectory);
          } catch (error) {
            if (isErrno(error, "EEXIST")) continue;
            throw error;
          }
          await syncDirectory(folder);
          await trash.remove(id);
          return { path: parent ? `${parent}/${candidate}` : candidate };
        }
      });
    },

    /** Removes one item in the trash for good. */
    async deleteFromTrash(id: string): Promise<void> {
      return serialised(async () => {
        await findInTrash(id);
        await trash.remove(id);
      });
    },

    /**
     * Removes everything in the trash for good, entries an interrupted change
     * left without metadata included, and any staging files left behind. Runs
     * with no other change in progress, so none of them is in use.
     */
    async emptyTrash(): Promise<void> {
      return serialised(async () => {
        await trash.clear();
        const staging = join(root, APP_DIR, "tmp");
        for (const name of await readdir(staging).catch(() => [])) await rm(join(staging, name), { recursive: true, force: true });
      });
    },

    /**
     * Copies a drawing, as it is on disk, next to the original as "Name copy",
     * or "Name copy 2" and so on if that is taken. Never overwrites. Returns
     * where the copy is.
     */
    async duplicate(path: string): Promise<{ path: string }> {
      const file = await resolveDrawing(path);
      return serialised(async () => {
        const bytes = await readBytes(file, path);
        if (!isDrawing(bytes.toString("utf8"))) {
          throw new StoreError("damaged", `${path} is damaged or isn't an Excalidraw drawing`);
        }
        const slash = path.lastIndexOf("/");
        const parent = path.slice(0, Math.max(slash, 0));
        const stem = path.slice(slash + 1, -DRAWING_EXTENSION.length);
        const staged = await stage(bytes);
        try {
          for (let number = 1; ; number++) {
            const candidate = `${stem} copy${number === 1 ? "" : ` ${number}`}${DRAWING_EXTENSION}`;
            try {
              await addWithoutOverwriting(staged, join(dirname(file), candidate));
            } catch (error) {
              if (isErrno(error, "EEXIST")) continue;
              throw error;
            }
            await syncDirectory(dirname(file));
            history?.changed();
            return { path: parent ? `${parent}/${candidate}` : candidate };
          }
        } finally {
          await rm(staged, { force: true });
        }
      });
    },

    /** The names of the drawing's exports that are on disk now, whatever they are. */
    async exportsOf(path: string, formats: readonly ExportFormat[]): Promise<string[]> {
      const file = await resolveDrawing(path);
      const found: string[] = [];
      for (const format of formats) {
        if (await lstat(`${file}.${format}`).catch(() => null)) found.push(`${basename(file)}.${format}`);
      }
      return found;
    },

    /**
     * Writes exports beside a drawing: "Plan.excalidraw" gets "Plan.excalidraw.svg"
     * and so on. Existing files of those names are only replaced if `replace` is
     * true, and then each in one step. Every target is checked before anything is
     * written, so a refusal leaves all of them as they were, and if writing one
     * fails, those already written are put back as they were. Exports are ordinary
     * files from then on: nothing else here ever touches them.
     */
    async writeExports(
      path: string,
      files: { format: ExportFormat; bytes: Buffer }[],
      replace: boolean,
    ): Promise<ExportedFile[]> {
      const drawing = await resolveDrawing(path);
      return serialised(async () => {
        if (!(await stat(drawing).catch(() => null))?.isFile()) {
          throw new StoreError("not-found", `No drawing at ${path}`);
        }
        const targets = files.map(({ format, bytes }) => ({ format, file: `${drawing}.${format}`, bytes }));
        for (const { file } of targets) {
          const info = await lstat(file).catch(() => null);
          if (!info) continue;
          const name = basename(file);
          if (!info.isFile()) {
            throw new StoreError("exists", `"${name}" is in the way and isn't a file, so nothing was exported`);
          }
          if (!replace) throw new StoreError("exists", `"${name}" already exists`);
        }
        const staged: string[] = [];
        /** Copies of the files about to be replaced, by target, to put back if a later one fails. */
        const earlier = new Map<string, string>();
        /** Targets written so far. */
        const written: string[] = [];
        try {
          for (const { bytes } of targets) staged.push(await stage(bytes));
          if (replace) {
            for (const { file } of targets) {
              const content = await readFile(file).catch((error) => {
                if (isErrno(error, "ENOENT")) return null;
                throw error;
              });
              if (content !== null) earlier.set(file, await stage(content));
            }
          }
          for (const [index, { file, format }] of targets.entries()) {
            if (SIMULATE_EXPORT_FAILURE === format) throw Object.assign(new Error("simulated failure"), { code: "EIO" });
            if (replace) await rename(staged[index], file);
            else await addWithoutOverwriting(staged[index], file);
            written.push(file);
          }
        } catch (error) {
          // All or nothing: what was written is undone, and what it replaced put back.
          for (const file of written) {
            const copy = earlier.get(file);
            await (copy ? rename(copy, file) : rm(file, { force: true })).catch((undo) => console.error(undo));
          }
          if (isErrno(error, "EEXIST")) throw new StoreError("exists", "An export appeared meanwhile, so it wasn't replaced");
          throw error;
        } finally {
          for (const file of [...staged, ...earlier.values()]) await rm(file, { force: true });
        }
        await syncDirectory(dirname(drawing));
        return targets.map(({ file, bytes }) => ({ name: basename(file), size: bytes.length }));
      });
    },

    /** Creates a drawing. Never overwrites. */
    async create(path: string, content: string): Promise<{ hash: string }> {
      assertValid(content);
      const file = await resolveDrawing(path);
      return serialised(async () => {
        const staged = await stage(content);
        try {
          await addWithoutOverwriting(staged, file);
        } catch (error) {
          if (isErrno(error, "EEXIST")) throw new StoreError("exists", `${path} already exists`);
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `No folder for ${path}`);
          throw error;
        } finally {
          await rm(staged, { force: true });
        }
        await syncDirectory(dirname(file));
        history?.changed();
        return { hash: hashOf(content) };
      });
    },
  };
}

export type Store = ReturnType<typeof createStore>;
