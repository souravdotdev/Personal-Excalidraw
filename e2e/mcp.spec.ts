import { createDrawing, createFolder, drawingWith } from "./api";
import { expect, test } from "./fixtures";
import { connectOverHttp, resultOf } from "./mcp";

test("Claude can list the folders and drawings", async ({ app }) => {
  await createFolder(app, "Work");
  await createFolder(app, "Work/Auth");
  await createFolder(app, "Empty");
  await createDrawing(app, drawingWith("a"), "Work/Auth/Login flow.excalidraw");
  await createDrawing(app, drawingWith("b"), "Sketch.excalidraw");

  const claude = await connectOverHttp(app);

  expect(await resultOf(claude, "list_drawings")).toEqual({
    folders: ["Empty", "Work", "Work/Auth"],
    drawings: ["Work/Auth/Login flow.excalidraw", "Sketch.excalidraw"],
  });
});
