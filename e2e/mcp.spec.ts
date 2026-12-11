import { createDrawing, createFolder, drawingWith } from "./api";
import { expect, test } from "./fixtures";
import { connectOverHttp, resultOf } from "./mcp";
import { ARCHITECTURE } from "./seed";

test("reading a drawing summarises its shapes, text and connections", async ({ app }) => {
  await app.write("Work/Architecture.excalidraw", ARCHITECTURE);

  const claude = await connectOverHttp(app);

  expect(await resultOf(claude, "read_drawing", { path: "Work/Architecture.excalidraw" })).toEqual({
    path: "Work/Architecture.excalidraw",
    shapes: [
      { id: "web", type: "rectangle", label: "Web app", x: 100, y: 100, width: 160, height: 80 },
      { id: "db", type: "ellipse", label: "Postgres", x: 500, y: 100, width: 160, height: 80 },
      { id: "logo", type: "image", x: 100, y: 300, width: 48, height: 48 },
    ],
    texts: [{ id: "title", text: "Production\nsetup", x: 100, y: 20, width: 200, height: 50 }],
    connections: [
      { id: "query", type: "arrow", from: "web", to: "db", label: "SQL", x: 268, y: 140, width: 224, height: 0 },
      { id: "loose", type: "arrow", from: "logo", to: null, x: 160, y: 324, width: 90, height: 40 },
    ],
  });
});

test("the full content is there on request, without the bytes of embedded images", async ({ app }) => {
  await app.write("Architecture.excalidraw", ARCHITECTURE);

  const claude = await connectOverHttp(app);
  const full = await resultOf(claude, "read_drawing", { path: "Architecture.excalidraw", detail: "full" });

  const onDisk = JSON.parse(ARCHITECTURE);
  expect(full.elements).toEqual(onDisk.elements);
  expect(full.appState).toEqual(onDisk.appState);
  expect(full.files).toEqual({ "red-dot": { id: "red-dot", mimeType: "image/png", created: 1 } });
});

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
