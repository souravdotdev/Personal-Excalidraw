import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { createDrawing, drawingWith, getDrawing, getTree } from "./api";
import { expect, test } from "./fixtures";

const drawing = (name: string, path: string) => ({ type: "drawing", name, path });
const folder = (name: string, path: string, children: object[] = []) => ({
  type: "folder",
  name,
  path,
  children,
});

test("the tree shows folders and drawings, folders first, in name order", async ({ app }) => {
  await app.write("Zebra.excalidraw", drawingWith("z"));
  await app.write("apple.excalidraw", drawingWith("a"));
  await app.write("Work/Auth/Flow 10.excalidraw", drawingWith("10"));
  await app.write("Work/Auth/Flow 2.excalidraw", drawingWith("2"));
  await mkdir(join(app.dir, "Empty"));
  await app.write("Work/notes.txt", "not a drawing");

  expect(await getTree(app)).toEqual([
    folder("Empty", "Empty"),
    folder("Work", "Work", [
      folder("Auth", "Work/Auth", [
        drawing("Flow 2", "Work/Auth/Flow 2.excalidraw"),
        drawing("Flow 10", "Work/Auth/Flow 10.excalidraw"),
      ]),
    ]),
    drawing("apple", "apple.excalidraw"),
    drawing("Zebra", "Zebra.excalidraw"),
  ]);
});

test("the app's own directory and other hidden entries are not in the tree", async ({ app }) => {
  // Creating through the API makes the app's hidden directory.
  await createDrawing(app, drawingWith("a"), "a.excalidraw");
  await app.write(".excalidraw-app/trash/x/payload/old.excalidraw", drawingWith("old"));
  await app.write(".hidden/secret.excalidraw", drawingWith("s"));
  await app.write(".secret.excalidraw", drawingWith("s"));

  expect(await getTree(app)).toEqual([drawing("a", "a.excalidraw")]);
});

test("symlinks that leave the folder or lead into hidden ones are left out and refused", async ({
  app,
}) => {
  await app.write(".excalidraw-app/old.excalidraw", drawingWith("old"));
  // Resolved inside the container, where /app is outside the drawings folder.
  await symlink("/app", join(app.dir, "outside"));
  await symlink(".excalidraw-app", join(app.dir, "sneaky"));
  await symlink(".", join(app.dir, "loop"));
  await symlink("nowhere", join(app.dir, "dangling.excalidraw"));

  expect(await getTree(app)).toEqual([]);
  expect((await getDrawing(app, "sneaky/old.excalidraw")).status).toBe(400);
});
