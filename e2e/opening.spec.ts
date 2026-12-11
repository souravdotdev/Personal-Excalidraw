import { openApp, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";
import { SEEDED_DRAWING } from "./seed";

test("opening a drawing and looking around leaves its file untouched", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, SEEDED_DRAWING);
  const stamp = await app.fileStamp();

  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  // Select everything, deselect, pan and zoom: none of it changes the drawing.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Escape");
  await page.mouse.move(640, 400);
  await page.mouse.wheel(150, 200);
  await page.keyboard.press("ControlOrMeta+Equal");
  await page.mouse.click(900, 600);
  // Longer than both autosave timers.
  await page.waitForTimeout(6000);

  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await app.fileStamp()).toBe(stamp);
  expect(await app.read()).toBe(SEEDED_DRAWING);
});
