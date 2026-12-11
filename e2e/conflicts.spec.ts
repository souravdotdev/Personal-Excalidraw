// The open drawing changes on disk while there are edits that aren't saved yet.
import type { Page } from "@playwright/test";
import { drawingWith, getTree } from "./api";
import { drawRectangle, entry, expectOpen, focusEditor, openApp, openDrawing, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

/** "Untitled (conflict 2026-01-31 14.05.09)". */
const COPY = /^Untitled \(conflict \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\)( \d+)?$/;

const conflictCopies = async (app: App) =>
  (await getTree(app)).filter((node: { name: string }) => COPY.test(node.name));

const types = async (app: App, path = DEFAULT_DRAWING) =>
  (await app.drawing(path))?.elements.map((e) => e.type);

const ids = async (app: App, path = DEFAULT_DRAWING) => (await app.drawing(path))?.elements.map((e) => e.id);

const notice = (page: Page) => page.getByRole("main").getByRole("alert").filter({ hasText: "changed on disk" });

/** Draws something and changes the file before autosave has saved it. */
async function causeConflict(page: Page, app: App) {
  await app.write(DEFAULT_DRAWING, drawingWith("before"));
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await drawRectangle(page);
  await app.write(DEFAULT_DRAWING, drawingWith("outside"));
}

test("both versions are kept, the one on disk is shown and the user is told", async ({ page, app }) => {
  await causeConflict(page, app);

  await expect(notice(page)).toContainText('"Untitled" changed on disk');
  const [copy] = await conflictCopies(app);
  await expect(notice(page)).toContainText(copy.name);
  // The local version, with what was drawn.
  expect(await types(app, copy.path)).toEqual(["rectangle", "rectangle"]);
  expect((await ids(app, copy.path))![0]).toBe("before");
  // The version from disk is untouched, and is the one open.
  expect(await app.read()).toBe(drawingWith("outside"));
  await expectOpen(page, DEFAULT_DRAWING);
  await expect(entry(page, copy.path)).toBeVisible();
  await expect(saveStatus(page)).toHaveText("Saved");

  // Editing carries on from the disk version.
  await focusEditor(page);
  await drawRectangle(page, 800, 500);
  await expect.poll(() => types(app)).toHaveLength(2);
  expect((await ids(app))![0]).toBe("outside");
  expect(await conflictCopies(app)).toHaveLength(1);
});

test("the user can open their version from the message", async ({ page, app }) => {
  await causeConflict(page, app);

  await notice(page).getByRole("button", { name: "Open my version" }).click();

  const [copy] = await conflictCopies(app);
  await expectOpen(page, copy.path);
  await expect(notice(page)).toBeHidden();
});

test("the message can be dismissed", async ({ page, app }) => {
  await causeConflict(page, app);

  await notice(page).getByRole("button", { name: "Dismiss" }).click();

  await expect(notice(page)).toBeHidden();
});

test("switching drawings right after a conflict keeps both versions", async ({ page, app }) => {
  await app.write("Other.excalidraw", drawingWith("other"));
  await causeConflict(page, app);

  // Before autosave or the next check notices.
  await openDrawing(page, "Other.excalidraw");

  await expect.poll(() => conflictCopies(app)).toHaveLength(1);
  const [copy] = await conflictCopies(app);
  expect(await types(app, copy.path)).toHaveLength(2);
  expect(await app.read()).toBe(drawingWith("outside"));
});

test("if the new version on disk is damaged, the local one is still kept", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await drawRectangle(page);
  await app.write(DEFAULT_DRAWING, "{");

  await expect(page.getByRole("heading", { name: `Couldn't open ${DEFAULT_DRAWING}` })).toBeVisible();
  const [copy] = await conflictCopies(app);
  expect(await types(app, copy.path)).toEqual(["rectangle"]);
  expect(await app.read()).toBe("{");
});
