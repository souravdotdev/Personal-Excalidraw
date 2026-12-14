// The app is dark from the start: the page, the canvas, a new Note and the History preview.
import type { Page } from "@playwright/test";
import { create, drawingWith, move } from "./api";
import { openApp, openDrawing, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";
import { markdownBox, newNote, noteDialog, surfaceOf } from "./snippets";

const CANVAS = "rgb(18, 18, 18)";
const darkEditor = (page: Page) => page.locator(".excalidraw.theme--dark");
const toggleCanvasTheme = (page: Page) => page.keyboard.press("Alt+Shift+D");

test("every drawing opens on a dark canvas", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));

  await openApp(page, app);
  await expect(darkEditor(page)).toBeVisible();
  // The badge on the canvas, too.
  await expect(saveStatus(page)).toHaveCSS("background-color", "rgb(31, 31, 35)");

  await openDrawing(page, "Other.excalidraw");
  await expect(darkEditor(page)).toBeVisible();
});

test("the editor and the page around it are never light while the app opens", async ({ page, app }) => {
  await page.addInitScript(() => {
    const seen = ((window as { lightSeen?: string[] }).lightSeen = [] as string[]);
    new MutationObserver(() => {
      const editor = document.querySelector(".excalidraw");
      if (editor && !editor.classList.contains("theme--dark")) seen.push(editor.className);
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });

  await openApp(page, app);

  expect(await page.evaluate(() => (window as { lightSeen?: string[] }).lightSeen)).toEqual([]);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(CANVAS);
});

test("the canvas can still be made light, and then dark again", async ({ page, app }) => {
  await openApp(page, app);

  await toggleCanvasTheme(page);
  await expect(darkEditor(page)).toHaveCount(0);

  await page.getByTestId("main-menu-trigger").click();
  await page.getByTestId("toggle-dark-mode").click();
  await expect(darkEditor(page)).toBeVisible();
});

test("a new note is dark, and can be made light", async ({ page, app }) => {
  await openApp(page, app);
  await newNote(page);

  await expect(noteDialog(page).getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(await surfaceOf(markdownBox(page))).toBe(CANVAS);

  await noteDialog(page).getByRole("radio", { name: "Light" }).check();
  expect(await surfaceOf(markdownBox(page))).toBe("rgb(255, 255, 255)");
});

test("the History preview shows a version as the canvas does, dark or light", async ({ page, app }) => {
  await create(app, drawingWith("a"), "a.excalidraw");
  // A rename keeps a version at once.
  await move(app, "a.excalidraw", DEFAULT_DRAWING);
  await openApp(page, app);
  const history = page.getByRole("dialog", { name: "History" });
  const picture = history.getByRole("img", { name: /^Preview/ });

  await page.getByRole("button", { name: "History" }).click();
  await expect(picture).toHaveCSS("background-color", CANVAS);
  await expect(picture.locator("svg")).toHaveAttribute("filter", /invert/);
  await page.keyboard.press("Escape");
  await expect(history).toBeHidden();

  await toggleCanvasTheme(page);
  await page.getByRole("button", { name: "History" }).click();
  await expect(picture).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(picture.locator("svg")).not.toHaveAttribute("filter", /invert/);
});
