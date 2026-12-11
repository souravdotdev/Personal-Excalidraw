import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { drawRectangle, openApp, saveStatus } from "./editor";
import { expect, test } from "./fixtures";
import { PNG_BASE64 } from "./seed";

/** Drops a PNG file onto the canvas, as if dragged from Finder. */
async function dropImage(page: Page, x = 500, y = 400) {
  const dataTransfer = await page.evaluateHandle((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "dot.png", { type: "image/png" }));
    return transfer;
  }, PNG_BASE64);
  await page.dispatchEvent("canvas.excalidraw__canvas.interactive", "drop", {
    dataTransfer,
    clientX: x,
    clientY: y,
  });
}

test("an added image is stored inside the drawing's file", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");

  await dropImage(page);

  await expect.poll(async () => Object.values((await app.drawing())?.files ?? {}).length).toBe(1);
  const { elements, files } = (await app.drawing())!;
  const image = elements.find((element) => element.type === "image");
  expect(files[image.fileId].dataURL).toMatch(/^data:image\/png;base64,.{20,}/);

  // And it survives a reload followed by another save.
  await openApp(page, app);
  await drawRectangle(page, 800, 500);
  await expect.poll(async () => (await app.drawing())?.elements.length).toBe(2);
  expect((await app.drawing())!.files[image.fileId].dataURL).toBe(files[image.fileId].dataURL);
});

test("a drawing can be exported as an image", async ({ page, app }) => {
  // Without the native save dialog, which a test can't operate, the editor downloads the file.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await openApp(page, app);
  await drawRectangle(page);
  await dropImage(page, 700, 500);
  await expect(saveStatus(page)).toHaveText("Saved");

  await page.keyboard.press("ControlOrMeta+Shift+E");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to PNG" }).click();

  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Untitled.*\.png$/);
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
});
