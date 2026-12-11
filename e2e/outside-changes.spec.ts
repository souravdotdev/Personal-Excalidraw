import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { drawingWith } from "./api";
import { drawRectangle, entry, openApp, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

/** "Within a few seconds". */
const SOON = { timeout: 6000 };

const RED = "#ff0000";

/** A drawing with a red canvas, so it shows on screen which version is open. */
const redDrawing = (id: string) =>
  JSON.stringify({ ...JSON.parse(drawingWith(id)), appState: { viewBackgroundColor: RED } });

/** The colour of an empty spot at the edge of the canvas. */
const canvasColour = (page: Page) =>
  page.locator("canvas.excalidraw__canvas.static").evaluate((canvas: HTMLCanvasElement) => {
    const pixel = canvas.getContext("2d")!.getImageData(canvas.width - 5, canvas.height / 2, 1, 1).data;
    return "#" + [...pixel.slice(0, 3)].map((n) => n.toString(16).padStart(2, "0")).join("");
  });

const elementIds = async (app: App, path = DEFAULT_DRAWING) =>
  (await app.drawing(path))?.elements.map((e) => e.id);

test("drawings and folders added outside the app appear", async ({ page, app }) => {
  await openApp(page, app);
  await expect(entry(page, DEFAULT_DRAWING)).toBeVisible();

  await app.write("Copied.excalidraw", drawingWith("a"));
  await app.write("Old work/2023/Plan.excalidraw", drawingWith("b"));
  await mkdir(join(app.dir, "Empty"));

  await expect(entry(page, "Copied.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Old work/2023/Plan.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Empty")).toBeVisible(SOON);
});

test("renames and deletions made outside the app are reflected", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Draft.excalidraw", drawingWith("b"));
  await app.write("Work/Plan.excalidraw", drawingWith("c"));
  await app.write("Junk/Scrap.excalidraw", drawingWith("d"));
  await openApp(page, app);
  await expect(entry(page, "Junk/Scrap.excalidraw")).toBeVisible();

  await rename(join(app.dir, "Draft.excalidraw"), join(app.dir, "Final.excalidraw"));
  await rename(join(app.dir, "Work"), join(app.dir, "Projects"));
  await rm(join(app.dir, "Junk"), { recursive: true });

  await expect(entry(page, "Final.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Projects/Plan.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Draft.excalidraw")).toBeHidden();
  await expect(entry(page, "Work")).toBeHidden();
  await expect(entry(page, "Junk")).toBeHidden();
});

test("the open drawing reloads when its file changes on disk", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("before"));
  await openApp(page, app);
  await expect.poll(() => canvasColour(page)).toBe("#ffffff");

  await app.write(DEFAULT_DRAWING, redDrawing("outside"));
  const stamp = await app.fileStamp();

  await expect.poll(() => canvasColour(page), SOON).toBe(RED);
  // Reloading isn't editing.
  await page.waitForTimeout(3000);
  expect(await app.fileStamp()).toBe(stamp);
  // Further edits build on the new version.
  await drawRectangle(page);
  await expect.poll(() => elementIds(app)).toHaveLength(2);
  expect((await elementIds(app))![0]).toBe("outside");
  await expect(saveStatus(page)).toHaveText("Saved");
});

test("the app's own saves don't reload the drawing", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page);
  await expect.poll(() => elementIds(app)).toHaveLength(1);
  // Long enough for the change to have been noticed, had it counted.
  await page.waitForTimeout(5000);

  // Undo history would be gone after a reload.
  await page.keyboard.press("ControlOrMeta+z");

  await expect.poll(() => elementIds(app)).toHaveLength(0);
});

test("unsaved changes aren't thrown away when the file changes on disk", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await drawRectangle(page);
  // Before autosave runs, so the edit is still unsaved when the change is noticed.
  await app.write(DEFAULT_DRAWING, redDrawing("outside"));

  await page.waitForTimeout(5000);

  expect(await canvasColour(page)).toBe("#ffffff");
  await expect(saveStatus(page)).toContainText("the file changed on disk");
  expect(await elementIds(app)).toEqual(["outside"]);
});

test("a drawing damaged outside the app is picked up once it's readable again", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, "{");
  await page.goto(app.url);
  await expect(page.getByRole("heading", { name: `Couldn't open ${DEFAULT_DRAWING}` })).toBeVisible();

  await app.write(DEFAULT_DRAWING, redDrawing("repaired"));

  await expect.poll(() => canvasColour(page).catch(() => null), SOON).toBe(RED);
});
