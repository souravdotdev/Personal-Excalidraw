import { drawingWith } from "./api";
import { entry, openApp, sidebar } from "./editor";
import { expect, test } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

test("a drawing dropped onto a folder moves into it", async ({ page, app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await app.write("Work/b.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await entry(page, "a.excalidraw").dragTo(entry(page, "Work"));

  await expect(entry(page, "Work/a.excalidraw")).toBeVisible();
  expect(await app.read("Work/a.excalidraw")).toBe(drawingWith("a"));
  await expect(sidebar(page).locator('[data-path="a.excalidraw"]')).toHaveCount(0);
});

test("a folder dropped onto another folder moves into it, with everything inside", async ({ page, app }) => {
  await app.write("Work/Deep/a.excalidraw", drawingWith("a"));
  await app.write("Archive/b.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await entry(page, "Work").dragTo(entry(page, "Archive"));

  await expect(entry(page, "Archive/Work/Deep/a.excalidraw")).toBeVisible();
  expect(await app.read("Archive/Work/Deep/a.excalidraw")).toBe(drawingWith("a"));
});

test("a folder can't be dropped into itself or into a folder inside it", async ({ page, app }) => {
  await app.write("Work/Sub/a.excalidraw", drawingWith("a"));
  await openApp(page, app);

  await entry(page, "Work").dragTo(entry(page, "Work/Sub"));
  await entry(page, "Work").dragTo(entry(page, "Work"), { targetPosition: { x: 120, y: 10 } });

  await expect(sidebar(page).getByRole("alert")).toBeHidden();
  await expect(entry(page, "Work/Sub/a.excalidraw")).toBeVisible();
  expect(await app.read("Work/Sub/a.excalidraw")).toBe(drawingWith("a"));
});

/** Holds the entry at `path` over `target`, part way through a drag. */
async function dragOver(page: Page, path: string, target: Locator) {
  await entry(page, path).hover();
  await page.mouse.down();
  await target.hover();
  // A second move, so the browser fires dragover on the target.
  await target.hover({ position: { x: 20, y: 10 } });
}

const dropTarget = (page: Page, path: string) => sidebar(page).locator(`[data-path="${path}"] > .entry`);

test("the folder about to receive a drop is highlighted, and only one it can go into", async ({ page, app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await app.write("Work/Sub/b.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await dragOver(page, "a.excalidraw", entry(page, "Work"));
  await expect(dropTarget(page, "Work")).toHaveAttribute("data-drop-target", "true");
  await entry(page, "Work/Sub").hover({ position: { x: 20, y: 10 } });
  await entry(page, "Work/Sub").hover();
  await expect(dropTarget(page, "Work/Sub")).toHaveAttribute("data-drop-target", "true");
  await expect(dropTarget(page, "Work")).not.toHaveAttribute("data-drop-target", "true");
  await page.mouse.up();
  await expect(sidebar(page).locator('[data-drop-target="true"]')).toHaveCount(0);

  await dragOver(page, "Work", entry(page, "Work/Sub"));
  await expect(sidebar(page).locator('[data-drop-target="true"]')).toHaveCount(0);
  await page.mouse.up();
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
