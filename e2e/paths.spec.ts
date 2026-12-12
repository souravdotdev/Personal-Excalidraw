import { symlink } from "node:fs/promises";
import { join } from "node:path";
import { createDrawing, drawingWith, getDrawing } from "./api";
import { expect, test } from "./fixtures";

const OUTSIDE = {
  "parent traversal": "../escaped.excalidraw",
  "traversal from a subfolder": "a/../../escaped.excalidraw",
  "an absolute path": "/tmp/escaped.excalidraw",
  "a hidden folder": ".excalidraw-app/escaped.excalidraw",
  "a hidden file": ".escaped.excalidraw",
  "something that isn't a drawing": "notes.txt",
  "no path at all": "",
};

for (const [what, path] of Object.entries(OUTSIDE)) {
  test(`the API refuses ${what}`, async ({ app }) => {
    expect((await getDrawing(app, path)).status).toBe(400);
    expect((await createDrawing(app, drawingWith("x"), path)).status).toBe(400);
  });
}

test("the API refuses a symlink that leaves the drawings folder", async ({ app }) => {
  // Resolved inside the container, where /tmp is outside the drawings folder.
  await symlink("/tmp", join(app.dir, "elsewhere"));

  expect((await createDrawing(app, drawingWith("x"), "elsewhere/escaped.excalidraw")).status).toBe(400);
});
