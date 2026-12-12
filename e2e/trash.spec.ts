import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  deleteFromTrash,
  drawingWith,
  emptyTrash,
  getTrash,
  getTree,
  restore,
  sendToTrash,
  trashed,
} from "./api";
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

test("a restored drawing is back where it was, and gone from the trash", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  const id = await trashed(app, "Work/a.excalidraw");

  const response = await restore(app, id);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ path: "Work/a.excalidraw" });
  expect(await app.read("Work/a.excalidraw")).toBe(drawingWith("a"));
  expect(await getTrash(app)).toEqual([]);
});

test("a deleted folder can be restored with its contents", async ({ app }) => {
  await app.write("Work/Deep/a.excalidraw", drawingWith("a"));
  await app.write("Work/notes.txt", "mine");
  const id = await trashed(app, "Work");

  expect((await restore(app, id)).status).toBe(200);

  expect(await app.read("Work/Deep/a.excalidraw")).toBe(drawingWith("a"));
  expect(await app.read("Work/notes.txt")).toBe("mine");
});

test("restoring recreates folders that no longer exist", async ({ app }) => {
  await app.write("Work/Auth/a.excalidraw", drawingWith("a"));
  const id = await trashed(app, "Work/Auth/a.excalidraw");
  await rm(join(app.dir, "Work"), { recursive: true });

  expect((await restore(app, id)).status).toBe(200);

  expect(await app.read("Work/Auth/a.excalidraw")).toBe(drawingWith("a"));
});

test("restoring never overwrites a drawing: the restored one gets a new name", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("first"));
  const first = await trashed(app, "Work/a.excalidraw");
  await app.write("Work/a.excalidraw", drawingWith("second"));
  const second = await trashed(app, "Work/a.excalidraw");
  await app.write("Work/a.excalidraw", drawingWith("current"));

  expect(await (await restore(app, first)).json()).toEqual({ path: "Work/a (restored).excalidraw" });
  expect(await (await restore(app, second)).json()).toEqual({ path: "Work/a (restored 2).excalidraw" });

  expect(await app.read("Work/a.excalidraw")).toBe(drawingWith("current"));
  expect(await app.read("Work/a (restored).excalidraw")).toBe(drawingWith("first"));
  expect(await app.read("Work/a (restored 2).excalidraw")).toBe(drawingWith("second"));
});

test("restoring never merges into or replaces a folder, even an empty one", async ({ app }) => {
  await app.write("Work.v2/a.excalidraw", drawingWith("a"));
  const id = await trashed(app, "Work.v2");
  await mkdir(join(app.dir, "Work.v2"));

  expect(await (await restore(app, id)).json()).toEqual({ path: "Work.v2 (restored)" });

  expect(await list(app, "Work.v2")).toEqual([]);
  expect(await list(app, "Work.v2 (restored)")).toEqual(["a.excalidraw"]);
});

test("an item stays in the trash if a file is where its folder should be", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  const id = await trashed(app, "Work/a.excalidraw");
  await rm(join(app.dir, "Work"), { recursive: true });
  await app.write("Work", "not a folder");

  const response = await restore(app, id);

  expect(response.status).toBe(409);
  expect((await response.json()).message).toContain("Work");
  expect(await app.read("Work")).toBe("not a folder");
  expect(await getTrash(app)).toMatchObject([{ id }]);
});

test("restoring something that isn't in the trash fails", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  const id = await trashed(app, "a.excalidraw");
  await restore(app, id);

  expect((await restore(app, id)).status).toBe(404);
  expect((await restore(app, "..")).status).toBe(404);
  expect(await app.read("a.excalidraw")).toBe(drawingWith("a"));
});

/** The ids with anything at all left on disk. */
const onDisk = (app: App) => readdir(join(app.dir, ".excalidraw-app/trash"));

test("one item can be deleted for good, leaving the others", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  await app.write("b.excalidraw", drawingWith("b"));
  const folder = await trashed(app, "Work");
  const drawing = await trashed(app, "b.excalidraw");

  expect((await deleteFromTrash(app, folder)).status).toBe(200);

  expect(await getTrash(app)).toMatchObject([{ id: drawing }]);
  expect(await onDisk(app)).toEqual([drawing]);
  expect((await deleteFromTrash(app, folder)).status).toBe(404);
});

test("the trash can be emptied", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  await app.write("b.excalidraw", drawingWith("b"));
  await app.write("kept.excalidraw", drawingWith("kept"));
  await trashed(app, "Work");
  await trashed(app, "b.excalidraw");

  expect((await emptyTrash(app)).status).toBe(200);

  expect(await getTrash(app)).toEqual([]);
  expect(await onDisk(app)).toEqual([]);
  expect(await list(app)).toEqual(["kept.excalidraw"]);
});

test("emptying the trash also clears unfinished entries and leftover staging files", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await trashed(app, "a.excalidraw");
  // What an interrupted change leaves behind: no metadata, or a half-written file.
  await app.write(".excalidraw-app/trash/unfinished/payload/b.excalidraw", drawingWith("b"));
  await app.write(".excalidraw-app/tmp/0f1e2d3c", "half a drawing");

  expect((await emptyTrash(app)).status).toBe(200);

  expect(await readdir(join(app.dir, ".excalidraw-app/trash"))).toEqual([]);
  expect(await readdir(join(app.dir, ".excalidraw-app/tmp"))).toEqual([]);
});

test("an empty trash can be emptied", async ({ app }) => {
  expect((await emptyTrash(app)).status).toBe(200);
});

test("nothing is removed for being old, and newer items are listed first", async ({ app }) => {
  const meta = { originalPath: "old.excalidraw", kind: "drawing", reason: "deleted", trashedAt: "2001-01-01T00:00:00.000Z" };
  await app.write(".excalidraw-app/trash/ancient/meta.json", JSON.stringify(meta));
  await app.write(".excalidraw-app/trash/ancient/payload/old.excalidraw", drawingWith("old"));
  await app.write("new.excalidraw", drawingWith("new"));

  await trashed(app, "new.excalidraw");

  expect(await getTrash(app)).toMatchObject([{ originalPath: "new.excalidraw" }, { id: "ancient", ...meta }]);
  expect((await restore(app, "ancient")).status).toBe(200);
  expect(await app.read("old.excalidraw")).toBe(drawingWith("old"));
});
