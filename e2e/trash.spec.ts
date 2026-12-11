import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { drawingWith, getTrash, getTree, sendToTrash } from "./api";
import { expect, test, type App } from "./fixtures";

/** What the user can see in a folder on disk. */
const list = async (app: App, path = "") =>
  (await readdir(join(app.dir, path))).filter((name) => !name.startsWith(".")).sort();

test("a deleted drawing waits in the trash, with where and when it was removed", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  const before = Date.now();

  expect((await sendToTrash(app, "Work/a.excalidraw")).status).toBe(201);

  expect(await list(app, "Work")).toEqual([]);
  const entries = await getTrash(app);
  expect(entries).toMatchObject([{ originalPath: "Work/a.excalidraw", kind: "drawing", reason: "deleted" }]);
  // The container's clock may differ slightly from this one.
  expect(Math.abs(Date.parse(entries[0].trashedAt) - before)).toBeLessThan(60_000);
});

test("a deleted folder goes to the trash with everything in it", async ({ app }) => {
  await app.write("Work/Deep/a.excalidraw", drawingWith("a"));
  await app.write("Work/notes.txt", "mine");

  expect((await sendToTrash(app, "Work")).status).toBe(201);

  expect(await getTree(app)).toEqual([]);
  expect(await getTrash(app)).toMatchObject([{ originalPath: "Work", kind: "folder", reason: "deleted" }]);
});

test("each entry is kept on disk with what it was and where it came from", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));

  const { id, trashedAt } = await (await sendToTrash(app, "Work/a.excalidraw")).json();

  const entry = `.excalidraw-app/trash/${id}`;
  expect(JSON.parse(await app.read(`${entry}/meta.json`))).toEqual({
    originalPath: "Work/a.excalidraw",
    kind: "drawing",
    reason: "deleted",
    trashedAt,
  });
  expect(await app.read(`${entry}/payload/a.excalidraw`)).toBe(drawingWith("a"));
});

test("only drawings and folders in the drawings folder can be trashed", async ({ app }) => {
  await app.write("notes.txt", "mine");

  expect((await sendToTrash(app, "notes.txt")).status).toBe(400);
  expect((await sendToTrash(app, "missing.excalidraw")).status).toBe(404);
  for (const path of ["", "..", "/tmp", ".excalidraw-app"]) {
    expect((await sendToTrash(app, path)).status).toBe(400);
  }

  expect(await list(app)).toEqual(["notes.txt"]);
  expect(await getTrash(app)).toEqual([]);
});
