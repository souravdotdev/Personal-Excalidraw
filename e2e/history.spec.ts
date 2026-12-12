import { createDrawing, drawingWith, etagOf, getVersion, getVersions, saveDrawing } from "./api";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

/** Saves new content over what the drawing holds now, as the tab would. */
async function edit(app: App, content: string, path = DEFAULT_DRAWING) {
  const response = await saveDrawing(app, content, await etagOf(app, path), path);
  expect(response.ok).toBe(true);
}

const versionCount = async (app: App, path = DEFAULT_DRAWING) => (await getVersions(app, path)).length;

test.describe("after a quiet moment", () => {
  test.use({ appEnv: { HISTORY_QUIET_MS: "1000" } });

  test("an edited drawing gets a version, which holds what was saved", async ({ app }) => {
    await createDrawing(app, drawingWith("first"));
    await expect.poll(() => versionCount(app)).toBe(1);

    await edit(app, drawingWith("second"));

    await expect.poll(() => versionCount(app)).toBe(2);
    const [newest, oldest] = await getVersions(app);
    expect(Date.parse(newest.date)).toBeGreaterThanOrEqual(Date.parse(oldest.date));
    expect(await (await getVersion(app, DEFAULT_DRAWING, newest.id)).text()).toBe(drawingWith("second"));
    expect(await (await getVersion(app, DEFAULT_DRAWING, oldest.id)).text()).toBe(drawingWith("first"));
  });

  test("no version is kept when the drawing ends up as it was", async ({ app }) => {
    await createDrawing(app, drawingWith("first"));
    await expect.poll(() => versionCount(app)).toBe(1);

    await edit(app, drawingWith("second"));
    await edit(app, drawingWith("first"));
    await new Promise((resolve) => setTimeout(resolve, 3000));

    expect(await versionCount(app)).toBe(1);
  });
});

test.describe("while editing goes on", () => {
  test.use({ appEnv: { HISTORY_QUIET_MS: "60000", HISTORY_MAX_MS: "1500" } });

  test("versions are still kept every so often", async ({ app }) => {
    await createDrawing(app, drawingWith("start"));
    const until = Date.now() + 5000;
    for (let n = 0; Date.now() < until; n++) {
      await edit(app, drawingWith(`edit ${n}`));
      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    expect(await versionCount(app)).toBeGreaterThanOrEqual(2);
  });
});
