import { drawRectangle, openApp } from "./editor";
import { expect, test } from "./fixtures";

test("opening the app with an empty drawings folder shows the editor on a new drawing file", async ({
  page,
  app,
}) => {
  await openApp(page, app);

  await expect.poll(() => app.drawing()).toMatchObject({ type: "excalidraw", elements: [] });
});
