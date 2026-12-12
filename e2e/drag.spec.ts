import { drawingWith } from "./api";
import { entry, openApp, sidebar } from "./editor";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

test("a drawing dropped onto a folder moves into it", async ({ page, app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await app.write("Work/b.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await entry(page, "a.excalidraw").dragTo(entry(page, "Work"));

  await expect(entry(page, "Work/a.excalidraw")).toBeVisible();
  expect(await app.read("Work/a.excalidraw")).toBe(drawingWith("a"));
  await expect(sidebar(page).locator('[data-path="a.excalidraw"]')).toHaveCount(0);
});

/** Drags the entry at `path` onto the empty space below the tree. */
async function dropOnEmptySpace(page: Page, path: string) {
  const tree = sidebar(page).locator(".file-tree");
  const box = (await tree.boundingBox())!;
  await entry(page, path).dragTo(tree, { targetPosition: { x: box.width / 2, y: box.height - 20 } });
}

test("a folder dropped on the empty space of the sidebar moves to the top level", async ({ page, app }) => {
  await app.write("Work/Old/a.excalidraw", drawingWith("a"));
  await openApp(page, app);

  await dropOnEmptySpace(page, "Work/Old");

  await expect(entry(page, "Old/a.excalidraw")).toBeVisible();
  expect(await app.read("Old/a.excalidraw")).toBe(drawingWith("a"));
});
