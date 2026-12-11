// The open drawing's file is removed outside the app.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { drawingWith } from "./api";
import {
  drawRectangle,
  entry,
  expectOpen,
  focusEditor,
  openApp,
  openDrawing,
  saveStatus,
  sidebar,
} from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

const saveAgain = (page: Page) => page.getByRole("button", { name: "Save again" });

const elementCount = async (app: App, path = DEFAULT_DRAWING) =>
  (await app.drawing(path))?.elements.length;

const remove = (app: App, path = DEFAULT_DRAWING) => rm(join(app.dir, path), { recursive: true });

test("autosave stops, and the drawing can be saved again", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page);
  await expect.poll(() => elementCount(app)).toBe(1);

  await remove(app);

  await expect(saveAgain(page)).toBeVisible();
  await expect(saveStatus(page)).toContainText("Not saved");
  await drawRectangle(page, 700, 500);
  // Longer than both autosave timers.
  await page.waitForTimeout(6000);
  expect(await app.drawing()).toBeNull();

  await saveAgain(page).click();

  await expect(saveAgain(page)).toBeHidden();
  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await elementCount(app)).toBe(2);
  await expectOpen(page, DEFAULT_DRAWING);
  // And autosave is back.
  await focusEditor(page);
  await drawRectangle(page, 900, 300);
  await expect.poll(() => elementCount(app)).toBe(3);
});

test("a drawing removed along with its folder can be saved again", async ({ page, app }) => {
  await app.write("Work/Old/Plan.excalidraw", drawingWith("a"));
  await openApp(page, app);
  await expectOpen(page, "Work/Old/Plan.excalidraw");

  await remove(app, "Work");
  await saveAgain(page).click();

  await expectOpen(page, "Work/Old/Plan.excalidraw");
  expect(await elementCount(app, "Work/Old/Plan.excalidraw")).toBe(1);
});

test("a save that finds the file gone doesn't bring it back", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");

  await drawRectangle(page);
  // Before autosave runs.
  await remove(app);

  await expect(saveAgain(page)).toBeVisible();
  await page.waitForTimeout(3000);
  expect(await app.drawing()).toBeNull();
});

test("with nothing unsaved, another drawing can be opened instead", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await remove(app);
  await expect(saveAgain(page)).toBeVisible();
  await openDrawing(page, "Other.excalidraw");

  await expect(saveAgain(page)).toBeHidden();
  await expect(entry(page, DEFAULT_DRAWING)).toBeHidden();
  expect(await app.drawing()).toBeNull();
});

test("unsaved changes keep the drawing open until it's saved again", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await remove(app);
  await expect(saveAgain(page)).toBeVisible();
  await drawRectangle(page);

  await entry(page, "Other.excalidraw").click();

  await expect(sidebar(page).getByRole("alert")).toContainText("Couldn't save");
  // The file is gone from the tree, so it's the notice that shows it's still open.
  await expect(page.getByRole("main").getByRole("alert")).toContainText('"Untitled" was removed');
  await saveAgain(page).click();
  await openDrawing(page, "Other.excalidraw");
  expect(await elementCount(app)).toBe(2);
});

test("if the file comes back, saving carries on", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);
  await remove(app);
  await expect(saveAgain(page)).toBeVisible();
  await drawRectangle(page);

  await app.write(DEFAULT_DRAWING, drawingWith("a"));

  await expect(saveAgain(page)).toBeHidden();
  await expect.poll(() => elementCount(app)).toBe(2);
});
