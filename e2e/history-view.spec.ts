import type { Page } from "@playwright/test";
import { createDrawing, etagOf, getVersions, move, saveDrawing } from "./api";
import { openApp } from "./editor";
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
  await createDrawing(app, drawingSaying("first"), "a.excalidraw");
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
  // Give autosave the chance to write anything it thinks changed.
  await page.waitForTimeout(1500);
  expect(await app.read(DEFAULT_DRAWING)).toBe(drawingSaying("second"));
});

test("a drawing with no versions yet says so", async ({ page, app }) => {
  await openApp(page, app);

  await page.getByRole("button", { name: "History" }).click();

  await expect(historyView(page)).toContainText("No earlier versions");
});
