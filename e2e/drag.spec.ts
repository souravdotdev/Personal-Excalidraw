import { drawingWith } from "./api";
import { entry, openApp, sidebar } from "./editor";
import { expect, test } from "./fixtures";

test("a drawing dropped onto a folder moves into it", async ({ page, app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await app.write("Work/b.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await entry(page, "a.excalidraw").dragTo(entry(page, "Work"));

  await expect(entry(page, "Work/a.excalidraw")).toBeVisible();
  expect(await app.read("Work/a.excalidraw")).toBe(drawingWith("a"));
  await expect(sidebar(page).locator('[data-path="a.excalidraw"]')).toHaveCount(0);
});
