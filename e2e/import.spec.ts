// Bringing a file in by dragging it into the app.
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { drawingWith } from "./api";
import { drawRectangle, entry, expectOpen, openApp, openDrawing } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

const CANVAS = "canvas.excalidraw__canvas.interactive";

interface Dropped {
  name: string;
  content: string | Buffer;
  type?: string;
}

/** Drops files onto the app, as if dragged from Finder. */
async function drop(page: Page, files: Dropped[], onto = CANVAS) {
  const dataTransfer = await page.evaluateHandle(
    (files) => {
      const transfer = new DataTransfer();
      for (const { name, base64, type } of files) {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], name, { type }));
      }
      return transfer;
    },
    files.map(({ name, content, type = "" }) => ({
      name,
      type,
      base64: Buffer.from(content).toString("base64"),
    })),
  );
  await page.dispatchEvent(onto, "drop", { dataTransfer, clientX: 700, clientY: 400 });
}

const elementIds = async (app: App, path: string) =>
  (await app.drawing(path))?.elements.map((e) => e.id);

test("a dropped drawing is imported, leaving the open one unchanged", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("mine"));
  await openApp(page, app);
  const stamp = await app.fileStamp();

  await drop(page, [{ name: "Architecture.excalidraw", content: drawingWith("theirs") }]);

  await expectOpen(page, "Architecture.excalidraw");
  expect(await app.read("Architecture.excalidraw")).toBe(drawingWith("theirs"));
  // Longer than both autosave timers.
  await page.waitForTimeout(6000);
  expect(await app.fileStamp()).toBe(stamp);
  expect(await app.read()).toBe(drawingWith("mine"));
});

test("importing never overwrites a drawing", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("mine"));
  await app.write("Plan.excalidraw", drawingWith("first"));
  await openApp(page, app);

  await drop(page, [{ name: "Plan.excalidraw", content: drawingWith("second") }]);
  await expectOpen(page, "Plan 2.excalidraw");
  await drop(page, [{ name: "Plan.excalidraw", content: drawingWith("third") }]);
  await expectOpen(page, "Plan 3.excalidraw");
  await drop(page, [{ name: "Untitled.excalidraw", content: drawingWith("fourth") }]);
  await expectOpen(page, "Untitled 2.excalidraw");

  expect(await elementIds(app, DEFAULT_DRAWING)).toEqual(["mine"]);
  expect(await elementIds(app, "Plan.excalidraw")).toEqual(["first"]);
  expect(await elementIds(app, "Plan 2.excalidraw")).toEqual(["second"]);
  expect(await elementIds(app, "Plan 3.excalidraw")).toEqual(["third"]);
});

test("a dropped drawing lands next to the open one, which is saved first", async ({ page, app }) => {
  await app.write("Work/Current.excalidraw", drawingWith("mine"));
  await openApp(page, app);

  await drawRectangle(page);
  // Well inside the 800 ms before autosave would have run by itself.
  await drop(page, [{ name: "New.excalidraw", content: drawingWith("theirs") }]);

  await expectOpen(page, "Work/New.excalidraw");
  expect(await elementIds(app, "Work/Current.excalidraw")).toHaveLength(2);
  expect(await elementIds(app, "Work/New.excalidraw")).toEqual(["theirs"]);
});

test("several drawings can be dropped at once, anywhere in the app", async ({ page, app }) => {
  await openApp(page, app);

  await drop(
    page,
    [
      { name: "One.excalidraw", content: drawingWith("one") },
      // The editor would load this over the open drawing, whatever it's called.
      { name: "Two.json", content: drawingWith("two"), type: "application/json" },
    ],
    "nav",
  );

  await expect(entry(page, "One.excalidraw")).toBeVisible();
  await expect(entry(page, "Two.excalidraw")).toBeVisible();
  expect(await elementIds(app, "One.excalidraw")).toEqual(["one"]);
  expect(await elementIds(app, "Two.excalidraw")).toEqual(["two"]);
  expect(await elementIds(app, DEFAULT_DRAWING)).toEqual([]);
});

test("an exported image with the drawing inside is imported too", async ({ page, app }) => {
  // Without the native save dialog, which a test can't operate, the editor downloads the file.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await openApp(page, app);
  await drawRectangle(page);
  await expect.poll(() => elementIds(app, DEFAULT_DRAWING)).toHaveLength(1);
  await page.keyboard.press("ControlOrMeta+Shift+E");
  await page.getByRole("checkbox", { name: /embed scene/i }).check({ force: true });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to PNG" }).click();
  const png = await readFile(await (await download).path());
  await app.write("Other.excalidraw", drawingWith("mine"));
  // A fresh page, without the export dialog in the way.
  await openApp(page, app);
  await openDrawing(page, "Other.excalidraw");

  await drop(page, [{ name: "Sketch.excalidraw.png", content: png, type: "image/png" }]);

  await expectOpen(page, "Sketch.excalidraw");
  const imported = (await app.drawing("Sketch.excalidraw"))!.elements;
  expect(imported.map((e) => e.type)).toEqual(["rectangle"]);
  expect(await app.read("Other.excalidraw")).toBe(drawingWith("mine"));
});

test("a dropped file that isn't a drawing changes nothing", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("mine"));
  await openApp(page, app);

  await drop(page, [{ name: "Broken.excalidraw", content: "{" }]);

  await expect(page.getByRole("alert")).toContainText("Broken.excalidraw");
  await expectOpen(page, DEFAULT_DRAWING);
  await expect(entry(page, "Broken.excalidraw")).toBeHidden();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("alert")).toBeHidden();
  expect(await app.read()).toBe(drawingWith("mine"));
});

test("a dropped shape library still goes to the editor", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("mine"));
  await openApp(page, app);
  const library = { type: "excalidrawlib", version: 2, libraryItems: [] };

  await drop(page, [{ name: "Shapes.excalidrawlib", content: JSON.stringify(library) }]);

  // The editor opens its library panel.
  await expect(page.locator(".layer-ui__library")).toBeVisible();
  await expectOpen(page, DEFAULT_DRAWING);
});

test("the editor offers no way to load a file over the open drawing", async ({ page, app }) => {
  await page.addInitScript(() => {
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await openApp(page, app);
  let askedForFile = false;
  page.on("filechooser", () => (askedForFile = true));

  await page.keyboard.press("ControlOrMeta+o");
  await page.getByTestId("main-menu-trigger").click();

  await expect(page.getByTestId("clear-canvas-button")).toBeVisible();
  await expect(page.getByTestId("load-button")).toBeHidden();
  expect(askedForFile).toBe(false);
});
