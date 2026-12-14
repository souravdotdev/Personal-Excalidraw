import { rm } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { join } from "node:path";
import { drawingWith } from "./api";
import { drawRectangle, entry, expectOpen, focusEditor, openApp, openDrawing, saveStatus, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";
import { breakSaving } from "./saving-failure";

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
  await breakSaving(app);
  await drawRectangle(page);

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

const hideSidebar = (page: Page) => sidebar(page).getByRole("button", { name: "Hide sidebar" });
const showSidebar = (page: Page) => page.getByRole("button", { name: "Show sidebar" });
const canvasWidth = async (page: Page) =>
  (await page.locator("canvas.excalidraw__canvas.interactive").boundingBox())!.width;

test("the sidebar can be hidden, which gives the editor its room, and shown again", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);
  const withSidebar = await canvasWidth(page);
  await expect(showSidebar(page)).toHaveCount(0);

  await hideSidebar(page).click();

  await expect(sidebar(page)).toBeHidden();
  await expect(showSidebar(page)).toBeVisible();
  await expect.poll(() => canvasWidth(page)).toBeGreaterThan(withSidebar + 200);

  await showSidebar(page).click();

  await expect(sidebar(page)).toBeVisible();
  await expect(showSidebar(page)).toHaveCount(0);
  await expect.poll(() => canvasWidth(page)).toBe(withSidebar);
  await expectOpen(page, DEFAULT_DRAWING);
});

const menuButton = (page: Page) => page.locator(".main-menu-trigger");

test("the button that shows the sidebar is level with the menu button and its size", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);

  await hideSidebar(page).click();

  // Polled: the sidebar button grows into place.
  await expect
    .poll(async () => {
      const menu = (await menuButton(page).boundingBox())!;
      const show = (await showSidebar(page).boundingBox())!;
      return {
        top: show.y - menu.y,
        gap: show.x - (menu.x + menu.width),
        width: show.width - menu.width,
        height: show.height - menu.height,
      };
    })
    .toEqual({ top: 0, gap: 8, width: 0, height: 0 });
});

/** How a corner button is painted, apart from where it is. */
const look = (button: Locator) =>
  button.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      radius: style.borderRadius,
      surface: style.backgroundColor,
      border: style.borderTopWidth,
      outline: style.boxShadow,
      glyph: style.color,
    };
  });

/** Waits for the show-sidebar button to look like the menu button, both at rest and then both hovered. */
async function expectPair(page: Page) {
  const looks: Record<string, unknown>[] = [];
  for (const hovered of [false, true]) {
    const menu = menuButton(page);
    const show = showSidebar(page);
    await (hovered ? menu.hover() : page.mouse.move(900, 500));
    // Polled: the colours fade from one to the next.
    let expected: Record<string, unknown> = {};
    await expect
      .poll(async () => {
        const next = await look(menu);
        const settled = JSON.stringify(next) === JSON.stringify(expected);
        expected = next;
        return settled;
      })
      .toBe(true);
    if (hovered) await show.hover();
    await expect.poll(() => look(show)).toEqual(expected);
    looks.push(expected);
  }
  return looks;
}

test("the two corner buttons look alike in the light theme and in the dark", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);
  await hideSidebar(page).click();

  await expect(page.locator(".excalidraw.theme--dark")).toBeVisible();
  const dark = await expectPair(page);
  await focusEditor(page);
  await page.keyboard.press("Alt+Shift+D");
  await expect(page.locator(".excalidraw.theme--dark")).toHaveCount(0);
  const light = await expectPair(page);

  expect(dark).not.toEqual(light);
});

test("with no editor open, the show-sidebar button keeps its place and its dark look", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Broken.excalidraw", "{");
  await openApp(page, app);
  await hideSidebar(page).click();
  // The light theme, to see that none of it is left behind.
  await focusEditor(page);
  await page.keyboard.press("Alt+Shift+D");
  await expect(page.locator(".excalidraw.theme--dark")).toHaveCount(0);
  await showSidebar(page).click();
  await entry(page, "Broken.excalidraw").click();
  await expect(page.getByRole("heading", { name: "Couldn't open Broken.excalidraw" })).toBeVisible();

  await hideSidebar(page).click();
  await page.mouse.move(900, 500);

  await expect.poll(() => showSidebar(page).boundingBox()).toEqual({ x: 60, y: 16, width: 36, height: 36 });
  await expect.poll(() => look(showSidebar(page))).toMatchObject({ surface: "rgb(35, 35, 41)", glyph: "rgb(227, 227, 232)" });
});

test("a hidden sidebar can't be reached with the keyboard", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);

  await hideSidebar(page).click();
  await expect(sidebar(page)).toBeHidden();

  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("nav")?.getAttribute("aria-label"))).not.toBe(
    "Drawings",
  );
});

test("whether the sidebar is showing is remembered when the page is reloaded", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);

  await hideSidebar(page).click();
  await page.reload();
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
  await expect(sidebar(page)).toBeHidden();
  await expect(showSidebar(page)).toBeVisible();

  await showSidebar(page).click();
  await page.reload();
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
  await expect(sidebar(page)).toBeVisible();
});
