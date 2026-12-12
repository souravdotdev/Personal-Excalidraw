// The private version history of one drawings folder: a git repository whose
// data lives in the app's hidden folder and whose work tree is the drawings
// folder. No repository of the user's is read or changed, and none of the
// user's or the system's git configuration applies.
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isPlainName } from "../shared/names";
import { DRAWING_EXTENSION, type HistoryStatus, type Version } from "../shared/protocol";
import { StoreError } from "./store";

/** The app's own hidden directory inside the drawings folder. */
const APP_DIR = ".excalidraw-app";

/** How long a changed drawing stays quiet before a version is kept. */
const QUIET_MS = Number(process.env.HISTORY_QUIET_MS ?? 2 * 60_000);

/** The longest a change waits to be kept while editing goes on. */
const LONGEST_MS = Number(process.env.HISTORY_MAX_MS ?? 10 * 60_000);

/**
 * What the history leaves out, in gitignore syntax: everything but drawings
 * (so no exports and no other files), and the app's own data.
 */
const EXCLUDED = ["*", "!*/", `!*${DRAWING_EXTENSION}`, "*.excalidraw.svg", "*.excalidraw.png", `/${APP_DIR}/`];

/** After this many versions, the repository is packed tightly again. */
const HOUSEKEEPING_EVERY = Number(process.env.HISTORY_HOUSEKEEPING_EVERY ?? 100);

/** Above this size on disk the app warns, and offers to tidy the history. */
const WARN_BYTES = Number(process.env.HISTORY_WARN_BYTES ?? 512 * 1024 * 1024);

/** Git commands that don't come back in this time count as failed. */
const COMMAND_TIMEOUT_MS = 60_000;

/** Every command gets its configuration here, so nothing on the machine changes what it does. */
const CONFIG = [
  "safe.directory=*",
  "core.hooksPath=/dev/null",
  "core.quotePath=off",
  "commit.gpgSign=false",
  "gc.auto=0",
  "user.name=Personal Excalidraw",
  "user.email=history@personal-excalidraw.invalid",
].flatMap((setting) => ["-c", setting]);

/** The history can't be used now. The message is fit to show. */
export class HistoryUnavailable extends Error {}

class GitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | undefined,
  ) {
    super(message);
  }
}

/** Checks that `path` names a drawing inside the folder, as the store would. */
function checkDrawingPath(path: string) {
  if (!path.split("/").every(isPlainName) || !path.endsWith(DRAWING_EXTENSION)) {
    throw new StoreError("invalid-path", `Not a drawing in the drawings folder: ${path}`);
  }
}

export function createHistory(root: string) {
  const gitDir = join(root, APP_DIR, "history.git");

  function git(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        "git",
        [...CONFIG, ...args],
        {
          cwd: root,
          env: {
            PATH: process.env.PATH,
            HOME: "/nonexistent",
            GIT_DIR: gitDir,
            GIT_WORK_TREE: root,
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_LITERAL_PATHSPECS: "1",
            GIT_TERMINAL_PROMPT: "0",
            LC_ALL: "C",
          },
          maxBuffer: 256 * 1024 * 1024,
          timeout: COMMAND_TIMEOUT_MS,
        },
        (error, stdout, stderr) => {
          if (!error) return resolve(stdout);
          if (error.code === "ENOENT") return reject(new GitError("git isn't installed", undefined));
          const code = typeof error.code === "number" ? error.code : undefined;
          reject(new GitError((stderr || error.message).trim(), code));
        },
      );
    });
  }

  /** Settles when the last git command queued so far is done. */
  let queue: Promise<unknown> = Promise.resolve();

  /** Why the history isn't working, as of the last time it was used; undefined if it is. */
  let problem: string | undefined;

  /**
   * Runs git work for this folder one piece at a time, and notes whether it
   * worked. A failure comes out as a HistoryUnavailable.
   */
  function serialised<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work).then(
      (value) => {
        problem = undefined;
        return value;
      },
      (error: Error) => {
        problem = `Version history isn't working (${error.message}). Earlier versions aren't being kept, but your drawings are still saved.`;
        throw new HistoryUnavailable(problem);
      },
    );
    queue = result.catch(() => {});
    return result;
  }

  /** What the repository takes on disk, as of the last time it was measured. */
  let bytes = 0;

  /** Measures the repository: loose objects, packs and leftovers. Runs in the queue. */
  async function measure() {
    const counts = Object.fromEntries(
      (await git(["count-objects", "-v"]))
        .trim()
        .split("\n")
        .map((line) => line.split(": ")),
    );
    bytes = ["size", "size-pack", "size-garbage"].reduce((sum, name) => sum + Number(counts[name] ?? 0), 0) * 1024;
  }

  let ready: Promise<void> | undefined;

  /** Makes the repository if there isn't one yet. */
  function prepare(): Promise<void> {
    ready ??= (async () => {
      // git makes the repository's own folder, but not the folders above it.
      // Never the drawings folder itself, though: if that is gone, it stays gone.
      await mkdir(join(root, APP_DIR)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
      await git(["init", "--quiet"]);
      // Only the user's drawings: not the app's own data, nor exports.
      await mkdir(join(gitDir, "info"), { recursive: true });
      await writeFile(join(gitDir, "info", "exclude"), EXCLUDED.join("\n") + "\n");
      // A repository of the user's around the drawings folder ignores the app's data.
      await writeFile(join(root, APP_DIR, ".gitignore"), "*\n");
      await measure();
    })();
    // Tried again next time if it failed.
    ready.catch(() => (ready = undefined));
    return ready;
  }

  /** Versions kept since the repository was last packed. */
  let sinceHousekeeping = 0;

  /**
   * Packs the repository's loose objects, so that it stays small and quick.
   * Queued behind the version just kept, it never holds up a save, which
   * doesn't wait on the history.
   */
  function housekeeping() {
    sinceHousekeeping = 0;
    serialised(async () => {
      await git(["gc", "--quiet"]);
      await measure();
    }).catch((error) => console.error("History:", error.message));
  }

  /** Keeps a version if anything changed since the last one. */
  async function commit(message: string) {
    await prepare();
    // No git command of ours is running (they run one at a time), so a lock
    // file can only be left from a crash, and would make every later one fail.
    await rm(join(gitDir, "index.lock"), { force: true });
    await git(["add", "--all"]);
    try {
      await git(["diff", "--cached", "--quiet"]);
      return; // nothing changed
    } catch (error) {
      if (!(error instanceof GitError && error.exitCode === 1)) throw error;
    }
    await git(["commit", "--quiet", "--no-verify", "-m", message]);
    await measure();
    if (++sinceHousekeeping >= HOUSEKEEPING_EVERY) housekeeping();
  }

  /** Runs out once changes have been quiet for a while. */
  let quietTimer: NodeJS.Timeout | undefined;
  /** Runs out a while after the first change not yet kept, however busy things are. */
  let longestTimer: NodeJS.Timeout | undefined;

  /** Keeps a version now if anything changed. Rejects with a HistoryUnavailable if it can't. */
  function keep(message: string): Promise<void> {
    clearTimeout(quietTimer);
    clearTimeout(longestTimer);
    quietTimer = longestTimer = undefined;
    return serialised(() => commit(message));
  }

  /**
   * Keeps a version now if anything changed. Never fails: a problem is logged.
   * With `waitMs`, settles after that long at the latest, while the version is
   * still kept in the background, so a slow git can hold nothing up for long.
   */
  function record(message: string, waitMs?: number): Promise<void> {
    const kept = keep(message).catch((error) => console.error("History:", error.message));
    if (waitMs === undefined) return kept;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)));
    return Promise.race([kept, late]).finally(() => clearTimeout(timer));
  }

  return {
    record,
    keep,

    /** Why the history isn't working, if it isn't. */
    status: (): HistoryStatus => ({
      ...(problem && { problem }),
      ...(bytes > WARN_BYTES && { large: { bytes } }),
    }),

    /**
     * Makes the repository as small as it can be without losing a version:
     * everything packed, and whatever no version needs any more thrown away.
     */
    async tidy(): Promise<HistoryStatus> {
      await serialised(async () => {
        await prepare();
        await git(["reflog", "expire", "--expire=now", "--all"]);
        await git(["gc", "--quiet", "--prune=now"]);
        sinceHousekeeping = 0;
        await measure();
      });
      return this.status();
    },

    /** A drawing was saved or created; a version is kept once things are quiet. */
    changed() {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => void record("Edited"), QUIET_MS);
      longestTimer ??= setTimeout(() => void record("Edited"), LONGEST_MS);
    },

    /** The versions of a drawing, newest first, following it across renames and moves. */
    async versions(path: string): Promise<Version[]> {
      checkDrawingPath(path);
      return serialised(async () => {
        await prepare();
        let log: string;
        try {
          log = await git(["log", "--follow", "--name-only", "--format=%x00%H%x09%cI", "--", path]);
        } catch (error) {
          // A repository without any commit yet.
          if (error instanceof GitError && /does not have any commits/.test(error.message)) return [];
          throw error;
        }
        return log
          .split("\0")
          .slice(1)
          .map((entry) => {
            const [header, ...names] = entry.split("\n").filter(Boolean);
            const [id, date] = header.split("\t");
            return { id, date, path: names[0] ?? path };
          });
      });
    },

    /** One version's content: the drawing at `path` as it was in version `id`. */
    async read(path: string, id: string): Promise<string> {
      const found = (await this.versions(path)).find((version) => version.id === id);
      if (!found) throw new StoreError("not-found", "That version of the drawing isn't in its history");
      return serialised(() => git(["show", `${found.id}:${found.path}`]));
    },
  };
}

export type History = ReturnType<typeof createHistory>;
