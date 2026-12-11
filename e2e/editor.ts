import { expect, type Page } from "@playwright/test";
import type { App } from "./fixtures";

/** Opens the app and waits until the editor is ready for input. */
export async function openApp(page: Page, app: App) {
  await page.goto(app.url);
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
}

/** Draws a rectangle with the mouse, like a user. */
export async function drawRectangle(page: Page, x = 400, y = 300, width = 160, height = 100) {
  await page.keyboard.press("r");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width, y + height, { steps: 5 });
  await page.mouse.up();
}

export const saveStatus = (page: Page) => page.getByTestId("save-status");
