/** Save this long after the last change. */
const IDLE_MS = 800;

/**
 * Decides when to save. Call `changed` after every change; `save` must write
 * the drawing as it is at the moment it's called.
 */
export function createAutosave(save: () => Promise<void>) {
  let idle: number | undefined;

  return {
    changed() {
      clearTimeout(idle);
      idle = window.setTimeout(() => void save(), IDLE_MS);
    },
  };
}
