import type { Page } from "@playwright/test";
import { drawRectangle, openApp, saveStatus } from "./editor";
import { expect, test } from "./fixtures";

/** Tries to close the tab; true if the browser asked the user to confirm. */
async function closingWarns(page: Page): Promise<boolean> {
  let warned = false;
  page.once("dialog", (dialog) => {
    warned = dialog.type() === "beforeunload";
    void dialog.dismiss();
  });
  const closed = page.waitForEvent("close", { timeout: 1000 }).then(
    () => true,
    () => false,
  );
  await page.close({ runBeforeUnload: true });
  await closed;
  return warned;
}

test("closing the tab with unsaved changes warns the user", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");

  await drawRectangle(page);

  expect(await closingWarns(page)).toBe(true);
});

test("closing the tab once everything is saved doesn't warn", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page);
  await expect(saveStatus(page)).toHaveText("Saving…");
  await expect(saveStatus(page)).toHaveText("Saved");

  expect(await closingWarns(page)).toBe(false);
});
