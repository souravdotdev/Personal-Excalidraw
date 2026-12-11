import { rm } from "node:fs/promises";
import { join } from "node:path";
import { drawingWith } from "./api";
import { drawRectangle, entry, expectOpen, openApp, openDrawing, saveStatus, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

const elementIds = async (app: App, path: string) =>
  (await app.drawing(path))!.elements.map((e) => e.id);
const elementCount = async (app: App, path: string) => (await app.drawing(path))?.elements.length;

test("the sidebar shows folders and drawings, but not the app's own directory", async ({
  page,
  app,
}) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Auth/Login.excalidraw", drawingWith("b"));
  await app.write(".excalidraw-app/trash/Old.excalidraw", drawingWith("c"));

  await openApp(page, app);

  await expect(entry(page, "Work")).toBeVisible();
  await expect(entry(page, "Work/Auth")).toBeVisible();
  await expect(entry(page, "Work/Auth/Login.excalidraw")).toBeVisible();
  await expect(sidebar(page)).not.toContainText("excalidraw-app");
  await expect(sidebar(page)).not.toContainText("Old");
});

test("a folder can be closed and opened again", async ({ page, app }) => {
  await app.write("Work/Login.excalidraw", drawingWith("a"));
  await openApp(page, app);

  await entry(page, "Work").click();
  await expect(entry(page, "Work/Login.excalidraw")).toBeHidden();
  await entry(page, "Work").click();
  await expect(entry(page, "Work/Login.excalidraw")).toBeVisible();
});

test("any drawing can be opened, and edits go to its file", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Other.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await expectOpen(page, DEFAULT_DRAWING);

  await openDrawing(page, "Work/Other.excalidraw");
  await drawRectangle(page);

  await expect.poll(() => elementCount(app, "Work/Other.excalidraw")).toBe(2);
  expect(await app.read()).toBe(drawingWith("a"));
});

test("unsaved changes are saved before switching to another drawing", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await drawRectangle(page);
  // Well inside the 800 ms before autosave would have run by itself.
  await openDrawing(page, "Other.excalidraw");

  // No polling: it must already be on disk.
  expect(await elementCount(app, DEFAULT_DRAWING)).toBe(2);
  await page.waitForTimeout(1500);
  expect(await elementIds(app, "Other.excalidraw")).toEqual(["b"]);

  await openDrawing(page, DEFAULT_DRAWING);
  await drawRectangle(page, 700, 500);
  await expect.poll(() => elementCount(app, DEFAULT_DRAWING)).toBe(3);
});

test("a drawing whose changes can't be saved stays open", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await drawRectangle(page);
  // Before autosave runs. With nothing unsaved, the app would just reload.
  await app.write(DEFAULT_DRAWING, drawingWith("changed-elsewhere"));

  await entry(page, "Other.excalidraw").click();

  await expect(sidebar(page).getByRole("alert")).toContainText("Couldn't save");
  await expectOpen(page, DEFAULT_DRAWING);
  await expect(saveStatus(page)).toContainText("Failed to save");
});

test("a damaged drawing shows an error, and another can still be opened", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Broken.excalidraw", "{");
  await openApp(page, app);

  await entry(page, "Broken.excalidraw").click();
  await expect(page.getByRole("heading", { name: "Couldn't open Broken.excalidraw" })).toBeVisible();

  await openDrawing(page, DEFAULT_DRAWING);
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
  expect(await app.read("Broken.excalidraw")).toBe("{");
});

test("reloading the page returns to the drawing that was open", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Other.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await openDrawing(page, "Work/Other.excalidraw");

  await page.reload();

  await expectOpen(page, "Work/Other.excalidraw");
});

test("if the drawing that was open is gone, another is opened", async ({ page, app }) => {
  await app.write("Keep.excalidraw", drawingWith("a"));
  await app.write("Gone.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await openDrawing(page, "Gone.excalidraw");

  await rm(join(app.dir, "Gone.excalidraw"));
  await page.reload();

  await expectOpen(page, "Keep.excalidraw");
  // Neither brought back the old one nor started a new one.
  await expect(entry(page, "Gone.excalidraw")).toBeHidden();
  await expect(entry(page, DEFAULT_DRAWING)).toBeHidden();
});
