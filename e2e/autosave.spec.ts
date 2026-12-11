import type { Page } from "@playwright/test";
import { drawRectangle, openApp } from "./editor";
import { expect, test, type App } from "./fixtures";

const elementCount = async (app: App) => (await app.drawing())?.elements.length;

/** Opens the app and waits for the new, empty drawing file to exist. */
async function openEmptyDrawing(page: Page, app: App) {
  await openApp(page, app);
  await expect.poll(() => elementCount(app)).toBe(0);
}

test("a change is saved once editing pauses for 800 ms", async ({ page, app }) => {
  await openEmptyDrawing(page, app);

  await drawRectangle(page);
  const lastChange = Date.now();

  await expect.poll(() => elementCount(app), { intervals: [50] }).toBe(1);
  const delay = Date.now() - lastChange;
  expect(delay).toBeGreaterThan(600);
  expect(delay).toBeLessThan(2500);
});

test("a change to a canvas setting is saved", async ({ page, app }) => {
  await openEmptyDrawing(page, app);

  // Toggles the grid.
  await page.keyboard.press("ControlOrMeta+Quote");

  await expect.poll(async () => (await app.drawing())!.appState.gridModeEnabled).toBe(true);
});

test("deleting a shape is saved", async ({ page, app }) => {
  await openEmptyDrawing(page, app);
  await drawRectangle(page);
  await expect.poll(() => elementCount(app)).toBe(1);

  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");

  await expect.poll(() => elementCount(app)).toBe(0);
});

test("continuous editing is saved at least every 5 seconds", async ({ page, app }) => {
  await openEmptyDrawing(page, app);
  const start = Date.now();
  const writes: number[] = [];
  let stamp = await app.fileStamp();

  // A shape every 300 ms or so, so editing never pauses for 800 ms.
  for (let i = 0; Date.now() - start < 12_000; i++) {
    await drawRectangle(page, 200 + (i % 8) * 100, 200 + (Math.floor(i / 8) % 5) * 80, 60, 40);
    await page.waitForTimeout(300);
    const next = await app.fileStamp();
    if (next !== stamp) writes.push(Date.now() - start);
    stamp = next;
  }

  expect(writes.length).toBeGreaterThanOrEqual(2);
  const gaps = writes.map((time, i) => time - (writes[i - 1] ?? 0));
  expect(Math.max(...gaps)).toBeLessThan(6500);
});
