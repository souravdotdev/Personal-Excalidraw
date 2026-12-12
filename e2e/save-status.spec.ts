import { drawRectangle, openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";
import { breakSaving } from "./saving-failure";

const elementCount = async (app: App) => (await app.drawing())?.elements.length;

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
