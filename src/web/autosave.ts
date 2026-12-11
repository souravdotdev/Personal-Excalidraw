/** Save this long after the last change… */
const IDLE_MS = 800;
/** …but never leave a change unsaved for longer than this while editing goes on. */
const MAX_WAIT_MS = 5000;

/**
 * Decides when to save. Call `changed` after every change; `save` must write
 * the drawing as it is at the moment it's called. Saves never overlap.
 */
export function createAutosave(save: () => Promise<void>) {
  let idle: number | undefined;
  let maxWait: number | undefined;
  /** There are changes that no save has picked up yet. */
  let pending = false;
  let saving: Promise<void> | undefined;

  function schedule() {
    clearTimeout(idle);
    idle = window.setTimeout(run, IDLE_MS);
    maxWait ??= window.setTimeout(run, MAX_WAIT_MS);
  }

  function clearTimers() {
    clearTimeout(idle);
    clearTimeout(maxWait);
    idle = maxWait = undefined;
  }

  function run() {
    clearTimers();
    // A save in progress picks this up when it finishes.
    if (saving || !pending) return;
    pending = false;
    saving = save().then(() => {
      saving = undefined;
      // Changes made during the save whose timers already fired.
      if (pending && idle === undefined) run();
    });
  }

  return {
    changed() {
      pending = true;
      schedule();
    },
  };
}
