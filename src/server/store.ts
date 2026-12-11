// The only code that touches the drawings folder.
import { createHash, randomUUID } from "node:crypto";
import { link, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { DRAWING_EXTENSION, type ErrorCode, type TreeNode } from "../shared/protocol";

/** The app's own hidden directory inside the drawings folder. */
const APP_DIR = ".excalidraw-app";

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

  /** The last write queued for each file. */
  const queues = new Map<string, Promise<unknown>>();

  /** Runs writes to the same file one at a time. */
  function serialised<T>(file: string, write: () => Promise<T>): Promise<T> {
    const result = (queues.get(file) ?? Promise.resolve()).then(write);
    const settled = result
      .catch(() => {})
      .then(() => {
        if (queues.get(file) === settled) queues.delete(file);
      });
    queues.set(file, settled);
    return result;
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

  return {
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
      return serialised(file, async () => {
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
      return serialised(folder, async () => {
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

    /** Creates a drawing. Never overwrites. */
    async create(path: string, content: string): Promise<{ hash: string }> {
      assertValid(content);
      const file = await resolveDrawing(path);
      return serialised(file, async () => {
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
