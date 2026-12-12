import { drawingWith } from "./api";
import { chooseAction, entry, expectOpen, openApp, openDrawing } from "./editor";
import { expect, test } from "./fixtures";
import { SEEDED_DRAWING } from "./seed";

test("a drawing is duplicated, images and all, and the copy can be opened", async ({ page, app }) => {
  await app.write("Work/Plan.excalidraw", SEEDED_DRAWING);
  await openApp(page, app);

  await chooseAction(page, "Work/Plan.excalidraw", "Duplicate");

  await expect(entry(page, "Work/Plan copy.excalidraw")).toBeVisible();
  expect(await app.read("Work/Plan copy.excalidraw")).toBe(SEEDED_DRAWING);
  expect(await app.read("Work/Plan.excalidraw")).toBe(SEEDED_DRAWING);
  await openDrawing(page, "Work/Plan copy.excalidraw");
  await expectOpen(page, "Work/Plan copy.excalidraw");
});

test("a copy takes the next free name and never overwrites", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("original"));
  await app.write("Plan copy.excalidraw", drawingWith("earlier copy"));
  await openApp(page, app);

  await chooseAction(page, "Plan.excalidraw", "Duplicate");
  await expect(entry(page, "Plan copy 2.excalidraw")).toBeVisible();
  await chooseAction(page, "Plan.excalidraw", "Duplicate");
  await expect(entry(page, "Plan copy 3.excalidraw")).toBeVisible();

  expect(await app.read("Plan copy.excalidraw")).toBe(drawingWith("earlier copy"));
  expect(await app.read("Plan copy 2.excalidraw")).toBe(drawingWith("original"));
  expect(await app.read("Plan copy 3.excalidraw")).toBe(drawingWith("original"));
});
