// Claude draws something new, through the app's MCP endpoint and a real tab.
import { readdir } from "node:fs/promises";
import { drawingWith } from "./api";
import { drawRectangle, expectOpen, openApp, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";
import { callTool, connectOverHttp, resultOf } from "./mcp";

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

test("Claude's new drawing is saved, labelled and connected, and appears in the open tab", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);

  const created = await resultOf(claude, "create_drawing", { path: "Work/Sketch.excalidraw", elements: BOXES });

  expect(created.path).toBe("Work/Sketch.excalidraw");
  expect(created.ids).toContain("a");
  expect(created.ids).toHaveLength(3);
  await expectOpen(page, "Work/Sketch.excalidraw");
  const saved = (await app.drawing("Work/Sketch.excalidraw"))!;
  const byId = (id: string) => saved.elements.find((element) => element.id === id);
  expect(saved.elements.find((element) => element.containerId === "a").text).toBe("Web");
  expect(saved.elements.find((element) => element.containerId === "b").text).toBe("DB");
  const arrow = saved.elements.find((element) => element.type === "arrow");
  expect(arrow.startBinding.elementId).toBe("a");
  expect(arrow.endBinding.elementId).toBe("b");
  // It runs from the first shape to the second, not from the corner of the canvas.
  expect(arrow.x).toBeGreaterThan(255);
  expect(arrow.x).toBeLessThan(285);
  expect(arrow.x + arrow.points[1][0]).toBeGreaterThan(385);
  expect(arrow.x + arrow.points[1][0]).toBeLessThan(405);
  expect(arrow.y + arrow.points[1][1]).toBeCloseTo(140, -1);
  expect(byId("a")).toMatchObject({ type: "rectangle", x: 100, y: 100, width: 160, height: 80 });
  expect(byId("b").boundElements).toContainEqual({ type: "arrow", id: arrow.id });
});

test("the drawing that was open is kept, and Claude's stays open after a reload", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page);
  const claude = await connectOverHttp(app);

  await resultOf(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

  expect((await app.drawing(DEFAULT_DRAWING))!.elements).toHaveLength(1);
  await page.reload();
  await expectOpen(page, "Sketch.excalidraw");
  await expect(saveStatus(page)).toContainText("Saved");
});

test("a path that is taken fails, and nothing changes", async ({ page, app }) => {
  await app.write("Open.excalidraw", drawingWith("first"));
  await app.write("Taken.excalidraw", drawingWith("mine"));
  await openApp(page, app);
  const stamp = await app.fileStamp("Taken.excalidraw");
  const claude = await connectOverHttp(app);

  const result = await callTool(claude, "create_drawing", { path: "Taken.excalidraw", elements: BOXES });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("Taken.excalidraw already exists");
  expect(await app.fileStamp("Taken.excalidraw")).toBe(stamp);
  expect(await app.read("Taken.excalidraw")).toBe(drawingWith("mine"));
  await expectOpen(page, "Open.excalidraw");
});

test("a request that can't be carried out creates no folders either", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);

  const result = await callTool(claude, "create_drawing", {
    path: "New folder/Sketch.excalidraw",
    elements: [{ type: "arrow", start: { id: "nowhere" } }],
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain('"nowhere"');
  expect(await readdir(app.dir)).not.toContain("New folder");
});

test("Claude doesn't switch drawings while the user is mid-stroke", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  await page.keyboard.press("r");
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(760, 380, { steps: 5 });

  const busy = await callTool(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

  expect(busy.isError).toBe(true);
  expect(busy.text).toContain("busy drawing");
  expect(busy.text).toContain("Try again");
  expect(await readdir(app.dir)).not.toContain("Sketch.excalidraw");
  await page.mouse.up();
  await resultOf(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });
  await expectOpen(page, "Sketch.excalidraw");
});

test("Claude doesn't switch drawings while the user is typing", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  await page.keyboard.press("t");
  await page.mouse.click(640, 300);
  await page.keyboard.type("Half a sent");

  const busy = await callTool(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

  expect(busy.isError).toBe(true);
  expect(busy.text).toContain("busy typing");
  expect(await readdir(app.dir)).not.toContain("Sketch.excalidraw");
  await page.keyboard.press("Escape");
  await resultOf(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });
  // What was typed is in the drawing that was left.
  await expect.poll(async () => (await app.drawing(DEFAULT_DRAWING))!.elements[0]?.text).toBe("Half a sent");
});

test("a frozen tab gives a timeout that says to bring the tab to the front", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  // Never returns, so the tab can't answer.
  void page.evaluate(() => { for (;;); }).catch(() => {});

  const result = await callTool(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("bring it to the front");
  expect(await readdir(app.dir)).not.toContain("Sketch.excalidraw");
});

test("a stroke started while Claude's icons are loading stops the create", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  await page.route("**/api/icons/**", async (route) => {
    await page.keyboard.press("r");
    await page.mouse.move(640, 300);
    await page.mouse.down();
    await page.mouse.move(760, 380, { steps: 5 });
    await route.continue();
  });

  const busy = await callTool(claude, "create_drawing", {
    path: "Sketch.excalidraw",
    elements: [{ type: "icon", icon: "logos:kubernetes", x: 0, y: 0, width: 80 }],
  });

  expect(busy.isError).toBe(true);
  expect(busy.text).toContain("busy drawing");
  expect(await readdir(app.dir)).not.toContain("Sketch.excalidraw");
  await page.mouse.up();
});
