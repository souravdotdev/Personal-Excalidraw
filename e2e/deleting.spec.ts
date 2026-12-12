import { drawingWith, getTrash } from "./api";
import { chooseAction, drawRectangle, entry, expectOpen, focusEditor, openApp, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";
import { breakSaving } from "./saving-failure";

const elementCount = async (app: App, path: string) => (await app.drawing(path))?.elements.length;
const trashedPaths = async (app: App) => (await getTrash(app)).map((e: any) => e.originalPath);
/** A file as it is in the trash. */
async function inTrash(app: App, name: string) {
  const [{ id }] = await getTrash(app);
  return app.drawing(`.excalidraw-app/trash/${id}/payload/${name}`);
}

test("a drawing can be sent to the trash from the sidebar", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await chooseAction(page, "Other.excalidraw", "Move to trash");

  await expect(entry(page, "Other.excalidraw")).toBeHidden();
  await expectOpen(page, DEFAULT_DRAWING);
  expect(await trashedPaths(app)).toEqual(["Other.excalidraw"]);
});

test("trashing the open drawing keeps its latest changes and opens another", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await expectOpen(page, DEFAULT_DRAWING);

  // Trashed before autosave has had a chance to run.
  await drawRectangle(page);
  await chooseAction(page, DEFAULT_DRAWING, "Move to trash");

  await expectOpen(page, "Other.excalidraw");
  expect((await inTrash(app, DEFAULT_DRAWING))!.elements).toHaveLength(2);
  await focusEditor(page);
  await drawRectangle(page);
  await expect.poll(() => elementCount(app, "Other.excalidraw")).toBe(2);
  // Autosave didn't bring the old file back.
  expect(await app.drawing(DEFAULT_DRAWING)).toBeNull();
});

test("trashing a folder that holds the open drawing opens another", async ({ page, app }) => {
  await app.write("Work/Deep/a.excalidraw", drawingWith("a"));
  await app.write("b.excalidraw", drawingWith("b"));
  await page.addInitScript(() => localStorage.setItem("open-drawing", "Work/Deep/a.excalidraw"));
  await openApp(page, app);
  await expectOpen(page, "Work/Deep/a.excalidraw");

  await chooseAction(page, "Work", "Move to trash");

  await expectOpen(page, "b.excalidraw");
  await expect(entry(page, "Work")).toBeHidden();
  expect(await trashedPaths(app)).toEqual(["Work"]);
});

test("trashing the only drawing starts a blank one", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);

  await chooseAction(page, DEFAULT_DRAWING, "Move to trash");

  await expect.poll(() => elementCount(app, DEFAULT_DRAWING)).toBe(0);
  await expectOpen(page, DEFAULT_DRAWING);
  expect(await trashedPaths(app)).toEqual([DEFAULT_DRAWING]);
});

test("a damaged drawing can be sent to the trash", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Broken.excalidraw", "{");
  await openApp(page, app);
  await entry(page, "Broken.excalidraw").click();
  await expectOpen(page, "Broken.excalidraw");

  await chooseAction(page, "Broken.excalidraw", "Move to trash");

  await expectOpen(page, DEFAULT_DRAWING);
  expect(await trashedPaths(app)).toEqual(["Broken.excalidraw"]);
});

test("a drawing whose changes can't be saved isn't trashed", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);
  await breakSaving(app);
  await drawRectangle(page);

  await chooseAction(page, DEFAULT_DRAWING, "Move to trash");

  await expect(sidebar(page).getByRole("alert")).toContainText("Couldn't save");
  await expectOpen(page, DEFAULT_DRAWING);
  expect(await trashedPaths(app)).toEqual([]);
});
