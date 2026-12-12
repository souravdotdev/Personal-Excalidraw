import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { create, drawingWith, etagOf, getVersions, move, saveDrawing } from "./api";
import { expect, test, type App } from "./fixtures";

/** What git says about how the app's private history is stored. */
async function storage(app: App): Promise<Record<string, number>> {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  const gitDir = join(app.dir, ".excalidraw-app/history.git");
  const { stdout } = await promisify(execFile)("git", ["-c", "safe.directory=*", "--git-dir", gitDir, "count-objects", "-v"], { env });
  return Object.fromEntries(stdout.trim().split("\n").map((line) => {
    const [name, value] = line.split(": ");
    return [name, Number(value)];
  }));
}

/**
 * Keeps `count` versions of a.excalidraw, each with different content.
 * Renames keep a version at once, so this doesn't wait for a quiet moment.
 */
async function keepVersions(app: App, count: number, content = (n: number) => drawingWith(`v${n}`)) {
  await create(app, content(0), "a.excalidraw");
  for (let n = 1; n < count; n++) {
    await saveDrawing(app, content(n), await etagOf(app, "a.excalidraw"), "a.excalidraw");
    expect((await move(app, "a.excalidraw", "b.excalidraw")).ok).toBe(true);
    expect((await move(app, "b.excalidraw", "a.excalidraw")).ok).toBe(true);
  }
}

test.describe("after many versions", () => {
  test.use({ appEnv: { HISTORY_HOUSEKEEPING_EVERY: "5" } });

  test("the history is packed tightly without being asked, and saving goes on", async ({ app }) => {
    await keepVersions(app, 4);

    // The versions kept so far were moved into a pack. (A fresh repository has none.)
    await expect.poll(async () => (await storage(app))["in-pack"]).toBeGreaterThan(0);
    expect((await getVersions(app, "a.excalidraw")).length).toBeGreaterThanOrEqual(7);
  });
});
