import type { Page } from "@playwright/test";
import { create, etagOf, getTree, getVersion, getVersions, move, saveDrawing } from "./api";
import { drawRectangle, expectOpen, focusEditor, openApp } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

/** A drawing holding one free text element with these words. */
const drawingSaying = (words: string) =>
  JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: [
      {
        id: "words",
        type: "text",
        x: 100,
        y: 100,
        width: 200,
        height: 25,
        text: words,
        originalText: words,
        fontSize: 20,
        fontFamily: 5,
        version: 1,
        versionNonce: 1,
      },
    ],
    appState: { viewBackgroundColor: "#ffffff" },
    files: {},
  });

const historyView = (page: Page) => page.getByRole("dialog", { name: "History" });
const versionItems = (page: Page) => historyView(page).getByRole("listitem");
const preview = (page: Page) => historyView(page).getByRole("img", { name: /^Preview/ });

/** A drawing with two kept versions, "first" and then "second". Renames keep a version at once. */
async function withTwoVersions(app: App) {
  await create(app, drawingSaying("first"), "a.excalidraw");
  await move(app, "a.excalidraw", "b.excalidraw");
  await saveDrawing(app, drawingSaying("second"), await etagOf(app, "b.excalidraw"), "b.excalidraw");
  await move(app, "b.excalidraw", DEFAULT_DRAWING);
  expect(await getVersions(app)).toHaveLength(4);
}

test("the History dialog lists the open drawing's versions and previews one without changing it", async ({ page, app }) => {
  await withTwoVersions(app);
  await openApp(page, app);

  await page.getByRole("button", { name: "History" }).click();

  await expect(versionItems(page)).toHaveCount(4);
  // Newest first, each with its date and time, and the newest shown to begin with.
  await expect(versionItems(page).first()).toContainText(String(new Date().getFullYear()));
  await expect(preview(page).locator("svg text")).toHaveText("second");
  // Where it was then, if it was called something else.
  await expect(versionItems(page).last()).toContainText("as a");

  await versionItems(page).last().getByRole("button").click();

  await expect(preview(page).locator("svg text")).toHaveText("first");
  await page.keyboard.press("Escape");
  await expect(historyView(page)).toBeHidden();
  // An edit of our own: once it is saved, so is anything the preview changed.
  await drawRectangle(page);
  await expect.poll(() => shown(app)).toEqual({ text: ["second"], rectangles: 1 });
});

test("a drawing with no versions yet says so", async ({ page, app }) => {
  await openApp(page, app);

  await page.getByRole("button", { name: "History" }).click();

  await expect(historyView(page)).toContainText("No earlier versions");
});

/** What the saved drawing shows: its text, and how many rectangles it has. */
async function shown(app: App, path = DEFAULT_DRAWING) {
  const live = ((await app.drawing(path))?.elements ?? []).filter((element) => !element.isDeleted);
  return {
    text: live.filter((element) => element.type === "text").map((element) => element.text),
    rectangles: live.filter((element) => element.type === "rectangle").length,
  };
}

test("restoring a version into the open drawing is one undo step, and keeps what was there first", async ({ page, app }) => {
  await withTwoVersions(app);
  await openApp(page, app);
  // A change not yet in the history.
  await drawRectangle(page);
  await expect.poll(() => shown(app)).toEqual({ text: ["second"], rectangles: 1 });

  await page.getByRole("button", { name: "History" }).click();
  await versionItems(page).last().getByRole("button").click();
  await historyView(page).getByRole("button", { name: "Restore", exact: true }).click();

  await expect(historyView(page)).toBeHidden();
  // Autosave writes it like any edit.
  await expect.poll(() => shown(app)).toEqual({ text: ["first"], rectangles: 0 });
  // What was there before is now a version of its own.
  const versions = await getVersions(app);
  expect(versions).toHaveLength(5);
  const before = JSON.parse(await (await getVersion(app, DEFAULT_DRAWING, versions[0].id)).text());
  expect(before.elements.filter((element: any) => element.type === "rectangle")).toHaveLength(1);

  await focusEditor(page);
  await page.keyboard.press("ControlOrMeta+z");

  await expect.poll(() => shown(app)).toEqual({ text: ["second"], rectangles: 1 });
});

test("restoring a version as a copy makes a new drawing and leaves the original alone", async ({ page, app }) => {
  await withTwoVersions(app);
  await openApp(page, app);

  await page.getByRole("button", { name: "History" }).click();
  await versionItems(page).last().getByRole("button").click();
  await historyView(page).getByRole("button", { name: "Restore as copy" }).click();

  await expect(historyView(page)).toBeHidden();
  const names: string[] = (await getTree(app)).map((node: { path: string }) => node.path);
  const copy = names.find((name) => /^Untitled \(restored \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\)\.excalidraw$/.test(name));
  expect(copy, `a restored copy among ${names.join(", ")}`).toBeDefined();
  expect(await shown(app, copy)).toEqual({ text: ["first"], rectangles: 0 });
  // The copy is opened, and the original is as it was.
  await expectOpen(page, copy!);
  // An edit of the copy: once it is saved, autosave has nothing left from before.
  await drawRectangle(page);
  await expect.poll(async () => (await shown(app, copy)).rectangles).toBe(1);
  expect(await app.read(DEFAULT_DRAWING)).toBe(drawingSaying("second"));
});
