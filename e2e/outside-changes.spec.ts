import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { drawingWith } from "./api";
import { entry, openApp } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";

/** "Within a few seconds". */
const SOON = { timeout: 6000 };

test("drawings and folders added outside the app appear", async ({ page, app }) => {
  await openApp(page, app);
  await expect(entry(page, DEFAULT_DRAWING)).toBeVisible();

  await app.write("Copied.excalidraw", drawingWith("a"));
  await app.write("Old work/2023/Plan.excalidraw", drawingWith("b"));
  await mkdir(join(app.dir, "Empty"));

  await expect(entry(page, "Copied.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Old work/2023/Plan.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Empty")).toBeVisible(SOON);
});

test("renames and deletions made outside the app are reflected", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Draft.excalidraw", drawingWith("b"));
  await app.write("Work/Plan.excalidraw", drawingWith("c"));
  await app.write("Junk/Scrap.excalidraw", drawingWith("d"));
  await openApp(page, app);
  await expect(entry(page, "Junk/Scrap.excalidraw")).toBeVisible();

  await rename(join(app.dir, "Draft.excalidraw"), join(app.dir, "Final.excalidraw"));
  await rename(join(app.dir, "Work"), join(app.dir, "Projects"));
  await rm(join(app.dir, "Junk"), { recursive: true });

  await expect(entry(page, "Final.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Projects/Plan.excalidraw")).toBeVisible(SOON);
  await expect(entry(page, "Draft.excalidraw")).toBeHidden();
  await expect(entry(page, "Work")).toBeHidden();
  await expect(entry(page, "Junk")).toBeHidden();
});
