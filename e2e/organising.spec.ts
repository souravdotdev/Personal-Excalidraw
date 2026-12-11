import { stat } from "node:fs/promises";
import { join } from "node:path";
import { drawingWith } from "./api";
import { chooseAction, drawRectangle, entry, expectOpen, focusEditor, openApp, openDrawing, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";
import type { Page } from "@playwright/test";

const elementCount = async (app: App, path: string) => (await app.drawing(path))?.elements.length;
const exists = (app: App, path: string) =>
  stat(join(app.dir, path)).then(
    () => true,
    () => false,
  );

/** Types a name into the sidebar's form and submits it. */
async function enterName(page: Page, name: string) {
  const input = sidebar(page).getByRole("textbox", { name: "Name" });
  await input.fill(name);
  await input.press("Enter");
}

test("a new drawing is created and opened", async ({ page, app }) => {
  await openApp(page, app);

  await sidebar(page).getByRole("button", { name: "New drawing" }).click();
  await enterName(page, "Architecture");

  await expectOpen(page, "Architecture.excalidraw");
  await drawRectangle(page);
  await expect.poll(() => elementCount(app, "Architecture.excalidraw")).toBe(1);
  expect(await elementCount(app, DEFAULT_DRAWING)).toBe(0);
});

test("folders can be nested, with drawings created inside them", async ({ page, app }) => {
  await openApp(page, app);

  await sidebar(page).getByRole("button", { name: "New folder" }).click();
  await enterName(page, "Work");
  await chooseAction(page, "Work", "New folder");
  await enterName(page, "Auth");
  await chooseAction(page, "Work/Auth", "New drawing");
  await enterName(page, "Login");

  await expectOpen(page, "Work/Auth/Login.excalidraw");
  expect(await elementCount(app, "Work/Auth/Login.excalidraw")).toBe(0);
});

test("creating something inside a closed folder opens the folder", async ({ page, app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  await openApp(page, app);
  await entry(page, "Work").click();

  await chooseAction(page, "Work", "New drawing");
  await enterName(page, "b");

  await expectOpen(page, "Work/b.excalidraw");
});

test("creating a drawing with a name that's taken changes nothing", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);

  await sidebar(page).getByRole("button", { name: "New drawing" }).click();
  await enterName(page, "Untitled");

  await expect(sidebar(page).getByRole("alert")).toContainText("already exists");
  expect(await app.read()).toBe(drawingWith("a"));
});

for (const name of ["a/b", ".hidden", "   "]) {
  test(`"${name}" is not accepted as a name`, async ({ page, app }) => {
    await openApp(page, app);

    await sidebar(page).getByRole("button", { name: "New folder" }).click();
    await enterName(page, name);

    await expect(sidebar(page).getByRole("alert")).toContainText("name");
  });
}

test("a name can be abandoned with Escape", async ({ page, app }) => {
  await openApp(page, app);

  await sidebar(page).getByRole("button", { name: "New folder" }).click();
  await sidebar(page).getByRole("textbox", { name: "Name" }).press("Escape");

  await expect(sidebar(page).getByRole("textbox")).toBeHidden();
});

test("the open drawing can be renamed, and saving carries on in the new file", async ({
  page,
  app,
}) => {
  await openApp(page, app);

  // Renamed before autosave has had a chance to run.
  await drawRectangle(page);
  await chooseAction(page, DEFAULT_DRAWING, "Rename");
  await enterName(page, "Renamed");
  await expectOpen(page, "Renamed.excalidraw");
  await expect.poll(() => elementCount(app, "Renamed.excalidraw")).toBe(1);
  await focusEditor(page);
  await drawRectangle(page, 640, 500);
  await expect.poll(() => elementCount(app, "Renamed.excalidraw")).toBe(2);

  expect(await exists(app, DEFAULT_DRAWING)).toBe(false);
  // The editor wasn't reloaded, so undo still reaches back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => elementCount(app, "Renamed.excalidraw")).toBe(1);

  await page.reload();
  await expectOpen(page, "Renamed.excalidraw");
});

test("a folder holding the open drawing can be renamed", async ({ page, app }) => {
  await app.write("Work/Deep/a.excalidraw", drawingWith("a"));
  await openApp(page, app);

  await chooseAction(page, "Work", "Rename");
  await enterName(page, "Projects");

  await expectOpen(page, "Projects/Deep/a.excalidraw");
  await focusEditor(page);
  await drawRectangle(page);
  await expect.poll(() => elementCount(app, "Projects/Deep/a.excalidraw")).toBe(2);
  expect(await exists(app, "Work")).toBe(false);
});

test("renaming onto a name that's taken changes nothing", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await chooseAction(page, DEFAULT_DRAWING, "Rename");
  await enterName(page, "Other");

  await expect(sidebar(page).getByRole("alert")).toContainText("already exists");
  await expectOpen(page, DEFAULT_DRAWING);
  expect(await app.read()).toBe(drawingWith("a"));
  expect(await app.read("Other.excalidraw")).toBe(drawingWith("b"));
  // And saving still goes to the original file.
  await focusEditor(page);
  await drawRectangle(page);
  await expect.poll(() => elementCount(app, DEFAULT_DRAWING)).toBe(2);
});

async function moveTo(page: Page, path: string, destination: string) {
  await chooseAction(page, path, "Move");
  await sidebar(page).getByRole("combobox", { name: "Move to" }).selectOption({ label: destination });
  await sidebar(page).getByRole("button", { name: "Move", exact: true }).click();
}

test("the open drawing can be moved into a folder and back", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Auth/b.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await openDrawing(page, DEFAULT_DRAWING);

  await moveTo(page, DEFAULT_DRAWING, "Work/Auth");
  await expectOpen(page, `Work/Auth/${DEFAULT_DRAWING}`);
  await focusEditor(page);
  await drawRectangle(page);
  await expect.poll(() => elementCount(app, `Work/Auth/${DEFAULT_DRAWING}`)).toBe(2);
  expect(await exists(app, DEFAULT_DRAWING)).toBe(false);

  await moveTo(page, `Work/Auth/${DEFAULT_DRAWING}`, "Drawings folder");
  await expectOpen(page, DEFAULT_DRAWING);
});

test("a folder can be moved, but not into itself", async ({ page, app }) => {
  await app.write("Work/Sub/a.excalidraw", drawingWith("a"));
  await app.write("Archive/b.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await chooseAction(page, "Work", "Move");
  await expect(sidebar(page).getByRole("combobox", { name: "Move to" }).getByRole("option")).toHaveText([
    "Archive",
  ]);
  await sidebar(page).getByRole("button", { name: "Cancel" }).click();

  await moveTo(page, "Work", "Archive");
  await expect(entry(page, "Archive/Work/Sub/a.excalidraw")).toBeVisible();
  expect(await app.read("Archive/Work/Sub/a.excalidraw")).toBe(drawingWith("a"));
});
