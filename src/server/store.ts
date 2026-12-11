// The only code that touches the drawings folder.
import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  open,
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
import { DRAWING_EXTENSION, type ErrorCode, type TreeNode } from "../shared/protocol";

/** The app's own hidden directory inside the drawings folder. */
const APP_DIR = ".excalidraw-app";
/** The user's own saved shapes, inside it. */
const LIBRARY_FILE = "library.excalidrawlib";

export class StoreError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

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

export function createStore(root: string) {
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
    if (path.includes("\0") || segments.some((s) => s === "" || s.startsWith("."))) throw invalid();

    const realRoot = await realpath(root);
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
      if (relative(realRoot, current).split(sep).some((s) => s.startsWith("."))) throw invalid();
    }
    return current;
  }

  /**
   * The folders and drawings in a folder, folders first. `ancestors` are the
   * real paths down to it, so that a symlink can't make the tree endless.
   */
  async function listFolder(dir: string, prefix: string, ancestors: string[]): Promise<TreeNode[]> {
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
        const children = await listFolder(real, `${path}/`, [...ancestors, real]);
        nodes.push({ type: "folder", name: entry.name, path, children });
      } else if (info.isFile() && entry.name.endsWith(DRAWING_EXTENSION)) {
        nodes.push({ type: "drawing", name: entry.name.slice(0, -DRAWING_EXTENSION.length), path });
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
   * Like `resolvePath`, but if the last segment is a symlink, gives the link
   * itself: moving it must not move what it points to.
   */
  async function resolveEntry(path: string): Promise<string> {
    await resolvePath(path);
    const slash = path.lastIndexOf("/");
    const parent = slash < 0 ? await realpath(root) : await resolvePath(path.slice(0, slash));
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
      // Unlike rename, link fails if the target already exists.
      await link(source, target);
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

  /** Writes the content to a staging file and flushes it to disk. */
  async function stage(content: string): Promise<string> {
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

  function assertValid(content: string) {
    if (!isDrawing(content)) throw new StoreError("invalid-content", "That isn't an Excalidraw drawing");
  }

  const libraryFile = () => join(root, APP_DIR, LIBRARY_FILE);

  return {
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

    /** Everything the user can see in the drawings folder. */
    async tree(): Promise<TreeNode[]> {
      const realRoot = await realpath(root);
      return listFolder(realRoot, "", [realRoot]);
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
      return serialised(async () => {
        const info = await lstat(source).catch((error) => {
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `Nothing at ${from}`);
          throw error;
        });
        const isFolder = info.isSymbolicLink() ? (await stat(source)).isDirectory() : info.isDirectory();
        if (!isFolder && !(from.endsWith(DRAWING_EXTENSION) && to.endsWith(DRAWING_EXTENSION))) {
          throw new StoreError("invalid-path", `A drawing's name ends in ${DRAWING_EXTENSION}`);
        }
        if (source === target) return;
        if (target.startsWith(source + sep)) {
          throw new StoreError("invalid-path", "A folder can't be moved into itself");
        }
        try {
          await moveWithoutOverwriting(source, target, info.isDirectory());
        } catch (error) {
          if (isErrno(error, "EEXIST")) throw new StoreError("exists", `${to} already exists`);
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `No folder for ${to}`);
          throw error;
        }
        await syncDirectory(dirname(target));
        if (dirname(source) !== dirname(target)) await syncDirectory(dirname(source));
      });
    },

    /** Creates a drawing. Never overwrites. */
    async create(path: string, content: string): Promise<{ hash: string }> {
      assertValid(content);
      const file = await resolveDrawing(path);
      return serialised(async () => {
        const staged = await stage(content);
        try {
          // Unlike rename, link fails if the target already exists.
          await link(staged, file);
        } catch (error) {
          if (isErrno(error, "EEXIST")) throw new StoreError("exists", `${path} already exists`);
          if (isErrno(error, "ENOENT")) throw new StoreError("not-found", `No folder for ${path}`);
          throw error;
        } finally {
          await rm(staged, { force: true });
        }
        await syncDirectory(dirname(file));
        return { hash: hashOf(content) };
      });
    },
  };
}

export type Store = ReturnType<typeof createStore>;
