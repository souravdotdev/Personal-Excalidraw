import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createDrawing, drawingWith, etagOf, saveDrawing } from "./api";
import { drawRectangle, openApp, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";

test("a save based on the current content replaces it", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));

  const response = await saveDrawing(app, drawingWith("second"), await etagOf(app));

  expect(response.status).toBe(200);
  expect(await app.read()).toBe(drawingWith("second"));
  // The new hash is the base for the next save.
  const { hash } = await response.json();
  expect((await saveDrawing(app, drawingWith("third"), `"${hash}"`)).status).toBe(200);
});

test("a save based on stale content is rejected", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));
  const stale = await etagOf(app);
  await app.write(DEFAULT_DRAWING, drawingWith("changed-elsewhere"));

  const response = await saveDrawing(app, drawingWith("mine"), stale);

  expect(response.status).toBe(412);
  expect(await app.read()).toBe(drawingWith("changed-elsewhere"));
});

test("a save that doesn't say what it was based on is rejected", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));

  expect((await saveDrawing(app, drawingWith("mine"), null)).status).toBe(428);
  expect(await app.read()).toBe(drawingWith("first"));
});

test("of several simultaneous saves from the same version, only one wins", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));
  const base = await etagOf(app);

  const ids = ["a", "b", "c", "d", "e", "f"];
  const responses = await Promise.all(ids.map((id) => saveDrawing(app, drawingWith(id), base)));

  expect(responses.map((r) => r.status).sort()).toEqual([200, 412, 412, 412, 412, 412]);
  const winner = ids[responses.findIndex((r) => r.status === 200)];
  expect(await app.read()).toBe(drawingWith(winner));
});

test("repeating a save whose response was lost succeeds", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));
  const base = await etagOf(app);
  await saveDrawing(app, drawingWith("second"), base);

  expect((await saveDrawing(app, drawingWith("second"), base)).status).toBe(200);
});

test("a reader never sees a half-written file", async ({ app }) => {
  // Big enough that writing it in place would take a while.
  const padding = "x".repeat(4_000_000);
  await app.write(DEFAULT_DRAWING, drawingWith("v0", padding));

  let saving = true;
  const writer = (async () => {
    let base = await etagOf(app);
    for (let i = 1; i <= 15; i++) {
      const response = await saveDrawing(app, drawingWith(`v${i}`, padding), base);
      base = `"${(await response.json()).hash}"`;
    }
    saving = false;
  })();
  while (saving) await expect(app.drawing()).resolves.toMatchObject({ type: "excalidraw" });
  await writer;

  expect((await app.drawing())!.elements[0].id).toBe("v15");
  expect(await readdir(join(app.dir, ".excalidraw-app", "tmp"))).toEqual([]);
});

test("creating a drawing never overwrites one", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));

  expect((await createDrawing(app, drawingWith("mine"))).status).toBe(409);
  expect(await app.read()).toBe(drawingWith("first"));
});

test("content that isn't a drawing is refused", async ({ app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("first"));

  expect((await saveDrawing(app, "{", await etagOf(app))).status).toBe(400);
  expect(await app.read()).toBe(drawingWith("first"));
});

test("the editor doesn't overwrite a file that changed under it", async ({ page, app }) => {
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await drawRectangle(page);
  // Before autosave runs. With nothing unsaved, the app would just reload.
  await app.write(DEFAULT_DRAWING, drawingWith("changed-elsewhere"));

  await expect(saveStatus(page)).toContainText("the file changed on disk");
  expect(await app.read()).toBe(drawingWith("changed-elsewhere"));
});
