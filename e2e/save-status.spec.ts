import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { drawRectangle, openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";

const elementCount = async (app: App) => (await app.drawing())?.elements.length;

/** Makes every save fail by putting a file where the staging directory goes. */
async function breakSaving(app: App) {
  const staging = join(app.dir, ".excalidraw-app", "tmp");
  await rm(staging, { recursive: true, force: true });
  await writeFile(staging, "");
  return () => rm(staging);
}

test("the indicator shows whether the drawing is saved", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");

  await drawRectangle(page);
  await expect(saveStatus(page)).toHaveText("Saving…");

  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await elementCount(app)).toBe(1);
});

test("a failed save is shown and retried until it succeeds", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  const repair = await breakSaving(app);

  await drawRectangle(page);
  await expect(saveStatus(page)).toContainText("Failed");
  expect(await elementCount(app)).toBe(0);

  await repair();
  // No further edit: the retry alone must get it to disk.
  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await elementCount(app)).toBe(1);
});
