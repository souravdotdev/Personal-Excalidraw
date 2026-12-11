import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { App } from "./fixtures";

const STAGING = ".excalidraw-app/tmp";

/**
 * Makes every save fail by putting a file where the staging directory goes.
 * Returns what puts it right again.
 */
export async function breakSaving(app: App) {
  await rm(join(app.dir, STAGING), { recursive: true, force: true });
  await app.write(STAGING, "");
  return () => rm(join(app.dir, STAGING));
}
