import { expect, type Page } from "@playwright/test";
import type { App } from "./fixtures";

/** Opens the app and waits until the editor is ready for input. */
export async function openApp(page: Page, app: App) {
  await page.goto(app.url);
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
}

/** The file browser. */
export const sidebar = (page: Page) => page.getByRole("navigation", { name: "Drawings" });

/** The sidebar's button for the drawing or folder at `path`. */
export const entry = (page: Page, path: string) =>
  sidebar(page).locator(`[data-path="${path}"] > .entry > .entry-name`);

export async function expectOpen(page: Page, path: string) {
  await expect(entry(page, path)).toHaveAttribute("aria-current", "page");
}

/** Switches to a drawing from the sidebar and waits until it's ready. */
export async function openDrawing(page: Page, path: string) {
  await entry(page, path).click();
  await expectOpen(page, path);
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
}

/** Picks an item from the actions menu of a drawing or folder. */
export async function chooseAction(
  page: Page,
  path: string,
  action:
    | "New drawing" | "New folder" | "Rename" | "Move" | "Duplicate" | "Export to folder" | "Move to trash",
) {
  const name = path.split("/").pop()!.replace(/\.excalidraw$/, "");
  await sidebar(page)
    .locator(`[data-path="${path}"] > .entry`)
    .getByRole("button", { name: `Actions for ${name}` })
    .click();
  await sidebar(page).getByRole("menuitem", { name: action, exact: true }).click();
}

/**
 * Clicks an empty spot on the canvas, so keyboard shortcuts reach the editor
 * again after the sidebar was used.
 */
export const focusEditor = (page: Page) => page.mouse.click(1100, 700);

/**
 * Draws a rectangle with the mouse, like a user. The default position is clear
 * of the sidebar and of the editor's properties panel.
 */
export async function drawRectangle(page: Page, x = 640, y = 300, width = 160, height = 100) {
  await page.keyboard.press("r");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width, y + height, { steps: 5 });
  await page.mouse.up();
}

export const saveStatus = (page: Page) => page.getByTestId("save-status");

const CANVAS = "canvas.excalidraw__canvas.interactive";

export interface Dropped {
  name: string;
  content: string | Buffer;
  type?: string;
}

/** Drops files onto the app, as if dragged from Finder. */
export async function drop(page: Page, files: Dropped[], onto = CANVAS) {
  const dataTransfer = await page.evaluateHandle(
    (files) => {
      const transfer = new DataTransfer();
      for (const { name, base64, type } of files) {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], name, { type }));
      }
      return transfer;
    },
    files.map(({ name, content, type = "" }) => ({
      name,
      type,
      base64: Buffer.from(content).toString("base64"),
    })),
  );
  await page.dispatchEvent(onto, "drop", { dataTransfer, clientX: 700, clientY: 400 });
}
