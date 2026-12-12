import { mkdir, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { createDrawing, drawingWith, etagOf, getTree, move, saveDrawing } from "./api";
import { expect, test, type App } from "./fixtures";

const list = async (app: App, path = "") =>
  (await readdir(join(app.dir, path))).filter((name) => !name.startsWith(".")).sort();

test("a drawing can be renamed", async ({ app }) => {
  await app.write("Old.excalidraw", drawingWith("a"));

  expect((await move(app, "Old.excalidraw", "New.excalidraw")).status).toBe(200);

  expect(await list(app)).toEqual(["New.excalidraw"]);
  expect(await app.read("New.excalidraw")).toBe(drawingWith("a"));
});

test("a drawing can be moved into a folder and out again", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await mkdir(join(app.dir, "Work"));

  expect((await move(app, "a.excalidraw", "Work/a.excalidraw")).status).toBe(200);
  expect(await list(app, "Work")).toEqual(["a.excalidraw"]);

  expect((await move(app, "Work/a.excalidraw", "a.excalidraw")).status).toBe(200);
  expect(await list(app)).toEqual(["Work", "a.excalidraw"]);
  expect(await list(app, "Work")).toEqual([]);
});

test("a folder is renamed and moved with everything in it", async ({ app }) => {
  await app.write("Work/Deep/a.excalidraw", drawingWith("a"));
  await mkdir(join(app.dir, "Archive"));

  expect((await move(app, "Work", "Archive/Old work")).status).toBe(200);

  expect(await list(app)).toEqual(["Archive"]);
  expect(await app.read("Archive/Old work/Deep/a.excalidraw")).toBe(drawingWith("a"));
});

test("moving never overwrites a drawing", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await app.write("b.excalidraw", drawingWith("b"));

  expect((await move(app, "a.excalidraw", "b.excalidraw")).status).toBe(409);

  expect(await app.read("a.excalidraw")).toBe(drawingWith("a"));
  expect(await app.read("b.excalidraw")).toBe(drawingWith("b"));
});

test("moving never merges into or replaces a folder, even an empty one", async ({ app }) => {
  await app.write("Full/a.excalidraw", drawingWith("a"));
  await app.write("Other/b.excalidraw", drawingWith("b"));
  await mkdir(join(app.dir, "Empty"));

  expect((await move(app, "Full", "Other")).status).toBe(409);
  expect((await move(app, "Full", "Empty")).status).toBe(409);

  expect(await list(app)).toEqual(["Empty", "Full", "Other"]);
  expect(await list(app, "Full")).toEqual(["a.excalidraw"]);
  expect(await list(app, "Empty")).toEqual([]);
});

test("a name can be changed in capitals only", async ({ app }) => {
  await app.write("work/flow.excalidraw", drawingWith("a"));

  expect((await move(app, "work/flow.excalidraw", "work/Flow.excalidraw")).status).toBe(200);
  expect((await move(app, "work", "Work")).status).toBe(200);

  expect(await list(app)).toEqual(["Work"]);
  expect(await list(app, "Work")).toEqual(["Flow.excalidraw"]);
});

test("a folder can't be moved into itself", async ({ app }) => {
  await app.write("Work/Sub/a.excalidraw", drawingWith("a"));

  expect((await move(app, "Work", "Work/Sub/Work")).status).toBe(400);

  expect(await list(app, "Work/Sub")).toEqual(["a.excalidraw"]);
});

test("moving something that doesn't exist, or into a missing folder, fails", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));

  expect((await move(app, "missing.excalidraw", "b.excalidraw")).status).toBe(404);
  expect((await move(app, "a.excalidraw", "Missing/a.excalidraw")).status).toBe(404);

  expect(await list(app)).toEqual(["a.excalidraw"]);
});

test("a drawing keeps its extension, and other files can't be moved", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));
  await app.write("notes.txt", "mine");

  expect((await move(app, "a.excalidraw", "a.txt")).status).toBe(400);
  expect((await move(app, "notes.txt", "notes.excalidraw")).status).toBe(400);

  expect(await list(app)).toEqual(["a.excalidraw", "notes.txt"]);
});

for (const path of ["../escaped.excalidraw", "/tmp/escaped.excalidraw", ".hidden.excalidraw", ".excalidraw-app/x.excalidraw", "elsewhere/x.excalidraw", ""]) {
  test(`nothing can be moved to or from "${path}"`, async ({ app }) => {
    await app.write("a.excalidraw", drawingWith("a"));
    await symlink("/tmp", join(app.dir, "elsewhere"));

    expect((await move(app, "a.excalidraw", path)).status).toBe(400);
    expect((await move(app, path, "b.excalidraw")).status).toBe(400);

    expect(await app.read("a.excalidraw")).toBe(drawingWith("a"));
  });
}

test("a save racing a move never brings the old file back", async ({ app }) => {
  // Big enough that the save is still being written when the move arrives.
  const padding = "x".repeat(4_000_000);
  await app.write("a.excalidraw", drawingWith("v0", padding));
  const base = await etagOf(app, "a.excalidraw");

  const [saved, moved] = await Promise.all([
    saveDrawing(app, drawingWith("v1", padding), base, "a.excalidraw"),
    move(app, "a.excalidraw", "b.excalidraw"),
  ]);

  expect(moved.status).toBe(200);
  // Either the save landed first and moved along, or it found nothing to save over.
  expect([200, 404]).toContain(saved.status);
  expect(await getTree(app)).toMatchObject([{ path: "b.excalidraw" }]);
  expect((await app.drawing("b.excalidraw"))!.elements[0].id).toBe(saved.status === 200 ? "v1" : "v0");
});

test.describe("on a drawings folder that can't make hard links", () => {
  // Stands in for a disk such as exFAT, where link() fails.
  test.use({ appEnv: { SIMULATE_NO_HARD_LINKS: "1" } });

  test("drawings are still created and moved, and still never overwritten", async ({ app }) => {
    expect((await createDrawing(app, drawingWith("a"), "a.excalidraw")).status).toBe(201);
    expect((await createDrawing(app, drawingWith("other"), "a.excalidraw")).status).toBe(409);
    expect(await app.read("a.excalidraw")).toBe(drawingWith("a"));
    await app.write("b.excalidraw", drawingWith("b"));

    expect((await move(app, "a.excalidraw", "b.excalidraw")).status).toBe(409);
    expect((await move(app, "a.excalidraw", "c.excalidraw")).status).toBe(200);

    expect(await list(app)).toEqual(["b.excalidraw", "c.excalidraw"]);
    expect(await app.read("c.excalidraw")).toBe(drawingWith("a"));
    expect(await app.read("b.excalidraw")).toBe(drawingWith("b"));
    expect(await readdir(join(app.dir, ".excalidraw-app/tmp"))).toEqual([]);
  });
});
