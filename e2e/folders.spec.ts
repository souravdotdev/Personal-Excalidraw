import { stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { createDrawing, createFolder, drawingWith } from "./api";
import { expect, test, type App } from "./fixtures";

const isFolder = async (app: App, path: string) => (await stat(join(app.dir, path))).isDirectory();

test("folders can be created and nested, and drawings created in them", async ({ app }) => {
  expect((await createFolder(app, "Work")).status).toBe(201);
  expect((await createFolder(app, "Work/Auth flows")).status).toBe(201);
  expect(await isFolder(app, "Work/Auth flows")).toBe(true);

  const path = "Work/Auth flows/Login.excalidraw";
  expect((await createDrawing(app, drawingWith("x"), path)).status).toBe(201);
  expect(await app.read(path)).toBe(drawingWith("x"));
});

test("creating a folder never replaces anything", async ({ app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  await app.write("notes", "mine");

  expect((await createFolder(app, "Work")).status).toBe(409);
  expect((await createFolder(app, "notes")).status).toBe(409);

  expect(await app.read("Work/a.excalidraw")).toBe(drawingWith("a"));
  expect(await app.read("notes")).toBe("mine");
});

test("a folder can't be created inside one that doesn't exist", async ({ app }) => {
  expect((await createFolder(app, "Missing/Child")).status).toBe(404);
});

for (const path of ["../escaped", "a/../../escaped", "/tmp/escaped", ".hidden", ".excalidraw-app/x", ""]) {
  test(`a folder can't be created at "${path}"`, async ({ app }) => {
    expect((await createFolder(app, path)).status).toBe(400);
  });
}

test("a folder can't be created through a symlink that leaves the drawings folder", async ({ app }) => {
  await symlink("/tmp", join(app.dir, "elsewhere"));

  expect((await createFolder(app, "elsewhere/escaped")).status).toBe(400);
});
