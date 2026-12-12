// The one rule for what a file or folder name may be, used by the server to
// check paths and by the app to check what the user types, so they can't drift.

/**
 * Whether `name` is one ordinary name in the drawings folder: not empty, not
 * a path, and not hidden (which also rules out "." and ".."), so that it can
 * never reach the app's own data.
 */
export const isPlainName = (name: string): boolean =>
  name !== "" && !name.includes("/") && !name.includes("\0") && !name.startsWith(".");

/** Said to the user when a name they typed isn't one. */
export const PLAIN_NAME_RULE = 'A name can\'t be empty, contain "/" or start with a dot.';
