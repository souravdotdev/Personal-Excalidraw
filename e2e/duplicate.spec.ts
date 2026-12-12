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
