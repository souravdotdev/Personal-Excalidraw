// Claude changes a drawing that exists, through the app's MCP endpoint and a real tab.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { getTrash, restore } from "./api";
import { drawRectangle, expectOpen, focusEditor, openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { callTool, connectOverHttp, resultOf } from "./mcp";
import { ARCHITECTURE } from "./seed";

const ARCH = "Arch.excalidraw";
const live = (elements: any[]) => elements.filter((element) => !element.isDeleted);
const byId = (elements: any[], id: string) => elements.find((element) => element.id === id);
const savedElements = async (app: App, path = ARCH) => live((await app.drawing(path))!.elements);
const undo = async (page: Page) => {
  await focusEditor(page);
  await page.keyboard.press("ControlOrMeta+z");
};
const copiesOf = async (app: App, path = ARCH) =>
  (await getTrash(app)).filter((entry: any) => entry.reason === "before-ai-edit" && entry.originalPath === path);

async function openArch(page: Page, app: App) {
  await app.write(ARCH, ARCHITECTURE);
  await openApp(page, app);
  await expectOpen(page, ARCH);
}

test("Claude adds a shape and an arrow from an existing shape; one Cmd+Z takes both back", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);

  const edited = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    add: [
      { id: "cache", type: "rectangle", x: 100, y: 250, width: 160, height: 80, label: "Cache" },
      { type: "arrow", start: { id: "web" }, end: { id: "cache" } },
    ],
  });

  expect(edited.added).toHaveLength(2);
  await expect.poll(async () => (await savedElements(app)).length).toBe(12);
  const saved = await savedElements(app);
  const arrow = byId(saved, edited.added[1]);
  expect(arrow.startBinding.elementId).toBe("web");
  expect(arrow.endBinding.elementId).toBe("cache");
  expect(byId(saved, "web").boundElements).toContainEqual({ type: "arrow", id: arrow.id });
  expect(byId(saved, "cache").boundElements).toContainEqual({ type: "arrow", id: arrow.id });
  // It runs between the two shapes, not from the corner of the canvas.
  expect(arrow.y).toBeGreaterThan(180);
  expect(arrow.y + arrow.points[1][1]).toBeLessThan(255);

  await undo(page);
  await expect.poll(async () => (await savedElements(app)).length).toBe(9);
  expect(byId(await savedElements(app), "web").boundElements).not.toContainEqual({ type: "arrow", id: arrow.id });
});

test("a new arrow can join two shapes that were already there", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);

  const edited = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    add: [{ type: "arrow", start: { id: "db" }, end: { id: "web" }, label: "replies" }],
  });

  await expect.poll(async () => (await savedElements(app)).length).toBe(11);
  const saved = await savedElements(app);
  const arrow = byId(saved, edited.added[0]);
  expect(arrow.startBinding.elementId).toBe("db");
  expect(arrow.endBinding.elementId).toBe("web");
  expect(byId(saved, "db").boundElements).toContainEqual({ type: "arrow", id: arrow.id });
  // What was already hooked up still is.
  expect(byId(saved, "db").boundElements).toContainEqual({ type: "text", id: "db-label" });
  expect(byId(saved, "web").boundElements).toContainEqual({ type: "arrow", id: "query" });
  // It starts at the database (x 500..660) and ends at the web app (x 100..260).
  expect(arrow.x).toBeGreaterThan(480);
  expect(arrow.x).toBeLessThan(500);
  expect(arrow.x + arrow.points[1][0]).toBeGreaterThan(260);
  expect(arrow.x + arrow.points[1][0]).toBeLessThan(290);
  expect(saved.find((element) => element.containerId === arrow.id).text).toBe("replies");
});

test("updating and removing in one edit is one undo step", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  const before = await savedElements(app);

  const edited = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    update: [
      { id: "web", label: "Frontend", backgroundColor: "#a5d8ff", x: 100, y: 200 },
      { id: "title", text: "Prod" },
    ],
    remove: ["logo"],
  });

  expect(edited).toMatchObject({ updated: ["web", "title"], removed: ["logo"] });
  await expect.poll(async () => byId(await savedElements(app), "web-label")?.text).toBe("Frontend");
  const saved = await savedElements(app);
  expect(byId(saved, "web")).toMatchObject({ backgroundColor: "#a5d8ff", y: 200 });
  expect(byId(saved, "title").text).toBe("Prod");
  expect(byId(saved, "logo")).toBeUndefined();
  // The label moved with its shape, and the arrow still starts at it.
  const web = byId(saved, "web");
  const label = byId(saved, "web-label");
  expect(label.y).toBeGreaterThan(web.y);
  expect(label.y + label.height).toBeLessThan(web.y + web.height);
  const query = byId(saved, "query");
  expect(query.startBinding.elementId).toBe("web");
  // It was at y 140; the web app is 100 lower now, so it starts lower.
  expect(query.y).toBeGreaterThan(190);
  // The arrow left over from the removed image is loose now.
  expect(byId(saved, "loose").startBinding).toBeNull();

  await undo(page);
  await expect.poll(async () => byId(await savedElements(app), "web-label")?.originalText).toBe("Web app");
  const restored = await savedElements(app);
  expect(restored.map((element) => element.id).sort()).toEqual(before.map((element) => element.id).sort());
  expect(byId(restored, "web")).toMatchObject({ y: 100, backgroundColor: "transparent" });
  expect(byId(restored, "title").originalText).toBe("Production\nsetup");
});

test("a drawing that isn't open is opened and edited", async ({ page, app }) => {
  await app.write("A.excalidraw", ARCHITECTURE);
  await app.write("B.excalidraw", ARCHITECTURE);
  await openApp(page, app);
  await expectOpen(page, "A.excalidraw");
  const claude = await connectOverHttp(app);

  await resultOf(claude, "edit_drawing", { path: "B.excalidraw", remove: ["db"] });

  await expectOpen(page, "B.excalidraw");
  expect(byId(await savedElements(app, "B.excalidraw"), "db")).toBeUndefined();
  expect(byId(await savedElements(app, "A.excalidraw"), "db")).toBeDefined();
  await undo(page);
  await expect.poll(async () => byId(await savedElements(app, "B.excalidraw"), "db")).toBeDefined();
});

test("unsaved changes are saved first, then a pre-edit copy goes to the trash; it restores beside the new drawing", async ({ page, app }) => {
  await openArch(page, app);
  await drawRectangle(page);
  const claude = await connectOverHttp(app);

  await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["db"] });

  const [copy] = await copiesOf(app);
  expect(copy).toBeDefined();
  const copied = JSON.parse(await readFile(join(app.dir, ".excalidraw-app/trash", copy.id, "payload", ARCH), "utf8"));
  // As it was before the edit: the user's rectangle is in it, and so is the database.
  expect(live(copied.elements)).toHaveLength(10);
  expect(byId(live(copied.elements), "db")).toBeDefined();
  expect(byId(await savedElements(app), "db")).toBeUndefined();

  const restored = await (await restore(app, copy.id)).json();
  expect(restored.path).toBe("Arch (restored).excalidraw");
  expect(byId(await savedElements(app), "db")).toBeUndefined();
  expect(byId(await savedElements(app, restored.path), "db")).toBeDefined();
});

test("a run of edits makes one copy; a change by the user makes the next edit copy again", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);

  await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["logo"] });
  await resultOf(claude, "edit_drawing", { path: ARCH, update: [{ id: "web", backgroundColor: "#ffc9c9" }] });
  await resultOf(claude, "edit_drawing", { path: ARCH, add: [{ type: "ellipse", x: 0, y: 500, width: 50, height: 50 }] });
  expect(await copiesOf(app)).toHaveLength(1);

  await drawRectangle(page);
  await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["title"] });
  expect(await copiesOf(app)).toHaveLength(2);
});

test.describe("when the last edit was a while ago", () => {
  test.use({ appEnv: { EDIT_COPY_WINDOW_MS: "1500" } });

  test("the next edit makes a new copy", async ({ page, app }) => {
    await openArch(page, app);
    const claude = await connectOverHttp(app);

    await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["logo"] });
    await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["title"] });
    expect(await copiesOf(app)).toHaveLength(1);
    await page.waitForTimeout(1700);
    await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["db"] });

    expect(await copiesOf(app)).toHaveLength(2);
  });
});

test("if the copy can't be made the edit is refused and nothing changes", async ({ page, app }) => {
  // A file where the trash folder should be.
  await app.write(".excalidraw-app/trash", "in the way");
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  const stamp = await app.fileStamp(ARCH);

  const result = await callTool(claude, "edit_drawing", { path: ARCH, remove: ["db"] });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("copy");
  expect(result.text).toContain("Nothing was changed");
  // Not changed on screen either: the database is still drawn and saves nothing new.
  await page.waitForTimeout(1200);
  expect(await app.fileStamp(ARCH)).toBe(stamp);
  expect(byId(await savedElements(app), "db")).toBeDefined();
});

test("an edit naming an element that isn't there changes nothing, and leaves no copy", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  const stamp = await app.fileStamp(ARCH);

  const edits = [
    { edit: { remove: ["db", "nowhere"] }, named: '"nowhere"' },
    { edit: { update: [{ id: "web", label: "X" }, { id: "nowhere", label: "Y" }] }, named: '"nowhere"' },
    { edit: { add: [{ type: "arrow", start: { id: "web" }, end: { id: "nowhere" } }] }, named: '"nowhere"' },
    { edit: { remove: ["removed"] }, named: '"removed"' },
  ];
  for (const { edit, named } of edits) {
    const result = await callTool(claude, "edit_drawing", { path: ARCH, ...edit });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(named);
  }

  await page.waitForTimeout(1200);
  expect(await app.fileStamp(ARCH)).toBe(stamp);
  expect(await copiesOf(app)).toHaveLength(0);
});

test("Claude doesn't edit while the user is mid-stroke or typing", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  await page.keyboard.press("r");
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(760, 380, { steps: 5 });

  const drawing = await callTool(claude, "edit_drawing", { path: ARCH, remove: ["db"] });

  expect(drawing.isError).toBe(true);
  expect(drawing.text).toContain("busy drawing");
  await page.mouse.up();
  await page.keyboard.press("Escape");

  await page.keyboard.press("t");
  await page.mouse.click(640, 500);
  await page.keyboard.type("Half a sent");
  const typing = await callTool(claude, "edit_drawing", { path: ARCH, remove: ["db"] });
  expect(typing.isError).toBe(true);
  expect(typing.text).toContain("busy typing");
  await page.keyboard.press("Escape");

  expect(await copiesOf(app)).toHaveLength(0);
  expect(byId(await savedElements(app), "db")).toBeDefined();
  // Once the user is done, the same edit goes through.
  await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["db"] });
  expect(byId(await savedElements(app), "db")).toBeUndefined();
});

test("with no tab open, or nothing to do, Claude is told so", async ({ app }) => {
  await app.write(ARCH, ARCHITECTURE);
  const claude = await connectOverHttp(app);

  const noTab = await callTool(claude, "edit_drawing", { path: ARCH, remove: ["db"] });
  const nothing = await callTool(claude, "edit_drawing", { path: ARCH });

  expect(noTab.text).toContain("Ask the user to open the app");
  expect(nothing.isError).toBe(true);
  expect(nothing.text).toContain("nothing to do");
});

test("a stroke started while Claude is saving and copying is never clobbered", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  // The user starts a stroke just as the copy of the drawing is being made.
  await page.route("**/api/drawing/pre-edit-copy*", async (route) => {
    await page.keyboard.press("r");
    await page.mouse.move(640, 300);
    await page.mouse.down();
    await page.mouse.move(760, 380, { steps: 5 });
    await route.continue();
  });

  const edited = await callTool(claude, "edit_drawing", { path: ARCH, remove: ["db"] });

  expect(edited.isError).toBe(true);
  expect(edited.text).toContain("busy drawing");
  expect(edited.text).toContain("Nothing was changed");
  await page.mouse.up();
  expect(byId(await savedElements(app), "db")).toBeDefined();
});

test("the user's autosave between Claude's edit and its report doesn't skip the next copy", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  // Hold back the tab's report of the edit, as if it were slow to arrive.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.routeWebSocket("**/ws", (ws) => {
    const server = ws.connectToServer();
    ws.onMessage(async (message) => {
      if (typeof message === "string" && message.includes('"response"') && message.includes('"added"')) await held;
      server.send(message);
    });
  });
  await page.reload();
  await expectOpen(page, ARCH);

  const first = callTool(claude, "edit_drawing", { path: ARCH, remove: ["db"] });
  await expect.poll(async () => byId(await savedElements(app), "db")).toBeUndefined();
  const afterEdit = (await savedElements(app)).length;
  // The user draws, and that is saved, before the server hears the edit is done.
  await drawRectangle(page);
  await expect.poll(async () => (await savedElements(app)).length).toBe(afterEdit + 1);
  release();
  expect((await first).isError).toBe(false);

  await resultOf(claude, "edit_drawing", { path: ARCH, remove: ["web"] });
  expect(await copiesOf(app)).toHaveLength(2);
});
