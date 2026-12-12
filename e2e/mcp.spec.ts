import { readdir } from "node:fs/promises";
import { createDrawing, createFolder, drawingWith } from "./api";
import { expect, test } from "./fixtures";
import { rawStatus } from "./http";
import { callTool, connectOverHttp, connectOverStdio, resultOf } from "./mcp";
import { ARCHITECTURE } from "./seed";

test("over stdio, Claude gets the same tools and results as over HTTP", async ({ app }) => {
  await app.write("Work/Architecture.excalidraw", ARCHITECTURE);

  const overHttp = await connectOverHttp(app);
  const overStdio = await connectOverStdio(app);

  expect((await overStdio.listTools()).tools).toEqual((await overHttp.listTools()).tools);
  const calls: [string, Record<string, unknown>][] = [
    ["list_drawings", {}],
    ["read_drawing", { path: "Work/Architecture.excalidraw" }],
    ["read_drawing", { path: "Missing.excalidraw" }],
  ];
  for (const [name, args] of calls) {
    expect(await callTool(overStdio, name, args)).toEqual(await callTool(overHttp, name, args));
  }
  await overStdio.close();
});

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

const UNREADABLE = {
  "that doesn't exist": ["Missing.excalidraw", "No drawing at Missing.excalidraw"],
  "that is damaged": ["Damaged.excalidraw", "Damaged.excalidraw is damaged"],
  "outside the drawings folder": ["../escaped.excalidraw", "Not a path in the drawings folder"],
};

for (const [what, [path, message]] of Object.entries(UNREADABLE)) {
  test(`reading a drawing ${what} says why it can't`, async ({ app }) => {
    await app.write("Damaged.excalidraw", "{ not a drawing");

    const claude = await connectOverHttp(app);
    const result = await callTool(claude, "read_drawing", { path });

    expect(result.isError).toBe(true);
    expect(result.text).toContain(message);
  });
}

test("no tool offers to delete, move or rename, and reading changes nothing", async ({ app }) => {
  await app.write("Work/Architecture.excalidraw", ARCHITECTURE);
  const before = await app.fileStamp("Work/Architecture.excalidraw");

  const claude = await connectOverHttp(app);
  const { tools } = await claude.listTools();
  await resultOf(claude, "list_drawings");
  await resultOf(claude, "read_drawing", { path: "Work/Architecture.excalidraw" });

  for (const { name } of tools) expect(name).not.toMatch(/delete|remove|trash|move|rename/);
  expect(await app.fileStamp("Work/Architecture.excalidraw")).toBe(before);
  // The app's own hidden data (such as its history) aside.
  const files = (await readdir(app.dir, { recursive: true })).filter((path) => !path.startsWith(".excalidraw-app"));
  expect(files).toEqual(["Work", "Work/Architecture.excalidraw"]);
});

test("a website can't reach Claude's tools through the user's browser", async ({ app }) => {
  for (const path of ["/mcp", "/api/tool/list_drawings"]) {
    for (const headers of [{ Origin: "https://evil.example" }, { Host: "evil.example" }]) {
      expect(await rawStatus(app.url + path, headers, "POST"), path).toBe(403);
    }
  }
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
