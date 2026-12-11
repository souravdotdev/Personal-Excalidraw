/** Save this long after the last change… */
const IDLE_MS = 800;
/** …but never leave a change unsaved for longer than this while editing goes on. */
const MAX_WAIT_MS = 5000;
/** A failed save is retried after 1 s, then 2 s, 4 s, and every 5 s from there. */
const retryDelay = (failures: number) => Math.min(1000 * 2 ** (failures - 1), 5000);

export type SaveStatus = "saved" | "saving" | "failed";

/**
 * Decides when to save. Call `changed` after every change; `save` must write
 * the drawing as it is at the moment it's called. Saves never overlap.
 */
export function createAutosave(
  save: () => Promise<void>,
  /** `error` is why the last save failed. */
  onStatus: (status: SaveStatus, error?: unknown) => void,
) {
  let idle: number | undefined;
  let maxWait: number | undefined;
  let retry: number | undefined;
  /** There are changes that no save has picked up yet. */
  let pending = false;
  let saving: Promise<void> | undefined;
  /** Failed saves in a row. While above zero, only the retry timer and `flush` save. */
  let failures = 0;
  let lastError: unknown;
  /** No save may start for now. */
  let held = false;
  /** There is no file to save to, until `resume`. */
  let suspended = false;

  function schedule() {
    clearTimeout(idle);
    idle = window.setTimeout(run, IDLE_MS);
    maxWait ??= window.setTimeout(run, MAX_WAIT_MS);
  }

  function clearTimers() {
    clearTimeout(idle);
    clearTimeout(maxWait);
    clearTimeout(retry);
    idle = maxWait = retry = undefined;
  }

  function run() {
    clearTimers();
    // A save in progress picks this up when it finishes.
    if (held || suspended || saving || !pending) return;
    pending = false;
    saving = save().then(
      () => {
        saving = undefined;
        failures = 0;
        if (!pending) return onStatus("saved");
        onStatus("saving");
        // Changes made during the save whose timers already fired.
        if (idle === undefined) run();
      },
      (error) => {
        console.error("Save failed", error);
        saving = undefined;
        pending = true;
        failures++;
        lastError = error;
        clearTimers();
        retry = window.setTimeout(run, retryDelay(failures));
        onStatus("failed", error);
      },
    );
  }

  return {
    /** True until every change is on disk. */
    hasUnsaved: () => pending || saving !== undefined,
    changed() {
      pending = true;
      if (suspended || failures > 0) return;
      onStatus("saving");
      schedule();
    },
    /** Saves now. Resolves once every change is on disk; rejects if a save fails. */
    async flush() {
      while (pending || saving) {
        if (suspended && !saving) throw new Error("There is no file to save to");
        run();
        await saving;
        if (failures > 0) throw lastError;
      }
    },
    /**
     * Runs `task` while no save is in progress or can start. Changes made in
     * the meantime are saved afterwards.
     */
    async hold(task: () => Promise<void>) {
      held = true;
      try {
        await saving;
        await task();
      } finally {
        held = false;
        run();
      }
    },
    /** Stops saving until `resume`. Changes made meanwhile are kept. */
    suspend() {
      suspended = true;
      clearTimers();
    },
    resume() {
      suspended = false;
      failures = 0;
      onStatus(pending ? "saving" : "saved");
      run();
    },
    /** Stops all timers, for good. */
    stop() {
      held = true;
      clearTimers();
    },
  };
}
