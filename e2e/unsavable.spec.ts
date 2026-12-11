// The open drawing has changes that can't be saved. The user isn't stuck with it.
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { drawingWith } from "./api";
import { drawRectangle, entry, expectOpen, openApp, openDrawing, saveStatus, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

/** Makes every save fail by putting a file where the staging directory goes. */
async function breakSaving(app: App) {
  const staging = join(app.dir, ".excalidraw-app", "tmp");
  await rm(staging, { recursive: true, force: true });
  await writeFile(staging, "").catch(async () => {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(app.dir, ".excalidraw-app"), { recursive: true });
    await writeFile(staging, "");
  });
}

const OTHER = "Other.excalidraw";

/** Opens a drawing, then draws something that can't be saved. */
async function drawUnsavable(page: Page, app: App) {
  await app.write(DEFAULT_DRAWING, drawingWith("saved"));
  await app.write(OTHER, drawingWith("other"));
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await breakSaving(app);
  await drawRectangle(page);
  await expect(saveStatus(page)).toContainText("Failed");
}

const notice = (page: Page) => page.getByRole("main").getByRole("alert");

async function discard(page: Page) {
  await notice(page).getByRole("button", { name: "Discard changes" }).click();
  await notice(page).getByRole("button", { name: "Yes, discard them" }).click();
}

test("the unsaved version can be downloaded", async ({ page, app }) => {
  await drawUnsavable(page, app);

  const downloading = page.waitForEvent("download");
  await notice(page).getByRole("button", { name: "Download a copy" }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toBe(DEFAULT_DRAWING);
  const drawing = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(drawing.elements.map((e: { type: string }) => e.type)).toEqual(["rectangle", "rectangle"]);
});

test("the changes can be discarded, which frees the user to open something else", async ({ page, app }) => {
  await drawUnsavable(page, app);
  await entry(page, OTHER).click();
  await expect(sidebar(page).getByRole("alert")).toContainText("Couldn't save");

  await discard(page);

  await expect(notice(page)).toBeHidden();
  await expect(saveStatus(page)).toHaveText("Saved");
  await expectOpen(page, DEFAULT_DRAWING);
  await openDrawing(page, OTHER);
  expect(await app.read()).toBe(drawingWith("saved"));
});

test("discarding is not done without asking again", async ({ page, app }) => {
  await drawUnsavable(page, app);

  await notice(page).getByRole("button", { name: "Discard changes" }).click();
  await notice(page).getByRole("button", { name: "Cancel" }).click();

  await entry(page, OTHER).click();
  await expect(sidebar(page).getByRole("alert")).toContainText("Couldn't save");
});

test("changes to a removed file can be discarded", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("saved"));
  await app.write(OTHER, drawingWith("other"));
  await openApp(page, app);
  await rm(join(app.dir, DEFAULT_DRAWING));
  await expect(notice(page)).toContainText("was removed");
  await drawRectangle(page);

  await discard(page);

  await expectOpen(page, OTHER);
  await expect(notice(page)).toBeHidden();
  expect(await app.drawing()).toBeNull();
});
