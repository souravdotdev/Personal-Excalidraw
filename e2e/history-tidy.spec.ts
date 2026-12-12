import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { promisify } from "node:util";
import { create, drawingWith, etagOf, getVersions, move, saveDrawing } from "./api";
import { openApp } from "./editor";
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

/** Bytes the history takes on disk, as git counts them. */
const size = async (app: App) => {
  const { size, "size-pack": packed, "size-garbage": garbage } = await storage(app);
  return (size + packed + garbage) * 1024;
};

test.describe("when the history is large", () => {
  // Small enough for a test to go over, and nothing packed without being asked.
  test.use({ appEnv: { HISTORY_WARN_BYTES: "400000", HISTORY_HOUSEKEEPING_EVERY: "1000" } });

  test("a notice warns about it, and tidying makes it smaller and keeps every version", async ({ page, app }) => {
    // Versions that differ a little in a lot of content, kept loose as git first stores them.
    const bulk = randomBytes(75_000).toString("base64");
    await keepVersions(app, 8, (n) => drawingWith(`v${n}`, bulk));
    const versions = await getVersions(app, "a.excalidraw");
    const before = await size(app);
    expect(before).toBeGreaterThan(400_000);

    await openApp(page, app);

    const notice = page.getByRole("alert").filter({ hasText: "history" });
    await expect(notice).toContainText("Version history is taking up");
    await notice.getByRole("button", { name: "Tidy history" }).click();

    await expect(notice).toBeHidden();
    expect(await size(app)).toBeLessThan(before / 2);
    expect(await getVersions(app, "a.excalidraw")).toEqual(versions);
  });

  test("a view-only tab says so too, but can't tidy", async ({ page: first, app }) => {
    const bulk = randomBytes(75_000).toString("base64");
    await keepVersions(app, 8, (n) => drawingWith(`v${n}`, bulk));
    await openApp(first, app);
    const second = await first.context().newPage();
    await openApp(second, app);
    await expect(first.getByText("this one is view-only")).toBeVisible();

    const notice = first.getByRole("alert").filter({ hasText: "history" });
    await expect(notice).toContainText("Version history is taking up");
    await expect(notice.getByRole("button", { name: "Tidy history" })).toHaveCount(0);
    await expect(second.getByRole("alert").filter({ hasText: "history" }).getByRole("button", { name: "Tidy history" })).toBeVisible();
  });
});
