// Claude draws something new, through the app's MCP endpoint and a real tab.
import { readdir } from "node:fs/promises";
import { expect, test } from "./fixtures";
import { callTool, connectOverHttp } from "./mcp";

const BOXES = [
  { id: "a", type: "rectangle", x: 100, y: 100, width: 160, height: 80, label: "Web" },
  { id: "b", type: "ellipse", x: 400, y: 100, width: 160, height: 80, label: "DB" },
  { type: "arrow", start: { id: "a" }, end: { id: "b" } },
];

test("with no tab open, Claude is asked to get the user to open the app", async ({ app }) => {
  const claude = await connectOverHttp(app);

  const result = await callTool(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("Ask the user to open the app");
  expect(await readdir(app.dir)).not.toContain("Sketch.excalidraw");
});
