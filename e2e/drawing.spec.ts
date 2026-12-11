import { drawRectangle, openApp } from "./editor";
import { expect, test } from "./fixtures";

test("opening the app with an empty drawings folder shows the editor on a new drawing file", async ({
  page,
  app,
}) => {
  await openApp(page, app);

  await expect.poll(() => app.drawing()).toMatchObject({ type: "excalidraw", elements: [] });
});

test("a drawn shape is saved to the file without any save action", async ({ page, app }) => {
  await openApp(page, app);

  await drawRectangle(page);

  await expect
    .poll(async () => (await app.drawing())?.elements)
    .toMatchObject([{ type: "rectangle", width: 160, height: 100 }]);
});

test("reloading the page shows the same drawing", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page);
  await expect.poll(async () => (await app.drawing())?.elements.length).toBe(1);
  const [drawn] = (await app.drawing())!.elements;

  await openApp(page, app);
  // A second shape is saved alongside the first only if the first was loaded.
  await drawRectangle(page, 700, 450);

  await expect.poll(async () => (await app.drawing())?.elements.length).toBe(2);
  expect((await app.drawing())!.elements[0]).toMatchObject({ id: drawn.id, x: drawn.x, y: drawn.y });
});
