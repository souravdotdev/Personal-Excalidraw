// Claude finds icons and places them, through the app's MCP endpoint and a real tab.
import type { Page } from "@playwright/test";
import { getTrash } from "./api";
import { expectOpen, focusEditor, openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { searchIcons } from "./icons";
import { callTool, connectOverHttp, resultOf } from "./mcp";
import { ARCHITECTURE } from "./seed";

const ARCH = "Arch.excalidraw";
const live = (elements: any[]) => elements.filter((element) => !element.isDeleted);
const byId = (elements: any[], id: string) => elements.find((element) => element.id === id);
const savedElements = async (app: App, path = ARCH) => live((await app.drawing(path))!.elements);

async function openArch(page: Page, app: App) {
  await app.write(ARCH, ARCHITECTURE);
  await openApp(page, app);
  await expectOpen(page, ARCH);
}

test("search_icons returns what the app's search returns", async ({ app }) => {
  const claude = await connectOverHttp(app);

  for (const q of ["kubernetes", "load balancer", "postgres"]) {
    const found = await resultOf(claude, "search_icons", { query: q, limit: 15 });
    const app_ = await searchIcons(app, { q, limit: 15 });
    expect(found.icons.length).toBeGreaterThan(0);
    expect(found).toEqual(app_);
  }
  const shapes = await resultOf(claude, "search_icons", { query: "kubernetes", category: "system-design" });
  expect(shapes).toEqual(await searchIcons(app, { q: "kubernetes", category: "system-design", limit: 20 }));
});

test("Claude is told of the symbols and can search them", async ({ app }) => {
  const claude = await connectOverHttp(app);

  const { description } = (await claude.listTools()).tools.find((tool) => tool.name === "search_icons")!;
  expect(description).toContain("Tabler");
  expect(description).toMatch(/Categories: tech, symbols,/);

  const found = await resultOf(claude, "search_icons", { query: "webhook", category: "symbols" });
  expect(found.icons[0]).toMatchObject({ id: "tabler:webhook", set: "Tabler", category: "symbols" });
});

test("Claude places an icon by id, with position, size and a label; one Cmd+Z takes it back", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);

  const edited = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    add: [{ id: "k8s", type: "icon", icon: "logos:kubernetes", x: 100, y: 400, width: 90, label: "Cluster" }],
  });

  expect(edited.added).toEqual(["k8s"]);
  await expect.poll(async () => (await savedElements(app)).length).toBe(11);
  const saved = await app.drawing(ARCH);
  const icon = byId(live(saved!.elements), "k8s");
  expect(icon).toMatchObject({ type: "image", x: 100, y: 400, width: 90 });
  expect(icon.height).toBeGreaterThan(50);
  expect(icon.height).toBeLessThan(120);
  expect(saved!.files[icon.fileId].mimeType).toBe("image/svg+xml");
  const label = live(saved!.elements).find((element) => element.type === "text" && element.text === "Cluster");
  expect(label.y).toBeGreaterThan(icon.y + icon.height);
  expect(label.x + label.width / 2).toBeCloseTo(145, -1);

  await focusEditor(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await savedElements(app)).length).toBe(9);
});

test("an arrow can bind to a placed icon, in the same edit or a later one", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);

  const first = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    add: [
      { id: "pg", type: "icon", icon: "logos:postgresql", x: 100, y: 450 },
      { type: "arrow", start: { id: "web" }, end: { id: "pg" } },
    ],
  });
  // The icon, its name and the arrow.
  await expect.poll(async () => (await savedElements(app)).length).toBe(12);
  let saved = await savedElements(app);
  const arrow = byId(saved, first.added[1]);
  expect(arrow.startBinding.elementId).toBe("web");
  expect(arrow.endBinding.elementId).toBe("pg");
  expect(byId(saved, "pg").type).toBe("image");
  expect(byId(saved, "pg").boundElements).toContainEqual({ type: "arrow", id: arrow.id });
  // It stops at the icon (y 450..), not on the far side of it.
  expect(arrow.y + arrow.points[1][1]).toBeGreaterThan(400);
  expect(arrow.y + arrow.points[1][1]).toBeLessThan(455);

  const second = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    add: [{ type: "arrow", start: { id: "pg" }, end: { id: "db" } }],
  });
  await expect.poll(async () => (await savedElements(app)).length).toBe(13);
  saved = await savedElements(app);
  expect(byId(saved, second.added[0]).startBinding.elementId).toBe("pg");
  expect(byId(saved, "pg").boundElements).toHaveLength(2);
});

test("create_drawing can place icons too", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);

  const created = await resultOf(claude, "create_drawing", {
    path: "Stack.excalidraw",
    elements: [
      { id: "a", type: "icon", icon: "logos:docker-icon", x: 50, y: 60, width: 100, height: 100 },
      { id: "b", type: "rectangle", x: 300, y: 60, width: 120, height: 100, label: "App" },
      { type: "arrow", start: { id: "a" }, end: { id: "b" } },
    ],
  });

  expect(created.ids).toHaveLength(3);
  await expectOpen(page, "Stack.excalidraw");
  const saved = (await app.drawing("Stack.excalidraw"))!;
  expect(byId(saved.elements, "a")).toMatchObject({ type: "image", x: 50, y: 60, width: 100, height: 100 });
  expect(Object.keys(saved.files)).toHaveLength(1);
  expect(saved.elements.find((element) => element.type === "arrow").startBinding.elementId).toBe("a");
});

test("a hand-drawn shape from search can be placed by id", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);

  const edited = await resultOf(claude, "edit_drawing", {
    path: ARCH,
    add: [{ type: "icon", icon: "system-design:load-balancer", x: 700, y: 500, label: "LB" }],
  });

  expect(edited.added.length).toBeGreaterThan(0);
  await expect.poll(async () => (await savedElements(app)).length).toBeGreaterThan(10);
  const added = (await savedElements(app)).filter((element) => edited.added.includes(element.id));
  expect(Math.min(...added.map((element) => element.x))).toBeCloseTo(700, 0);
  expect(Math.min(...added.map((element) => element.y))).toBeCloseTo(500, 0);
});

test("an unknown icon id changes nothing and says which one", async ({ page, app }) => {
  await openArch(page, app);
  const claude = await connectOverHttp(app);
  const stamp = await app.fileStamp(ARCH);

  const edit = await callTool(claude, "edit_drawing", {
    path: ARCH,
    remove: ["db"],
    add: [{ type: "icon", icon: "logos:not-a-real-icon-zzz", x: 0, y: 0 }],
  });
  const create = await callTool(claude, "create_drawing", {
    path: "New.excalidraw",
    elements: [{ type: "icon", icon: "nosuchset:thing" }],
  });

  for (const result of [edit, create]) {
    expect(result.isError).toBe(true);
    expect(result.text).toContain("no icon");
    expect(result.text).toContain("search_icons");
  }
  expect(edit.text).toContain("logos:not-a-real-icon-zzz");
  await page.waitForTimeout(1200);
  expect(await app.fileStamp(ARCH)).toBe(stamp);
  expect(byId(await savedElements(app), "db")).toBeDefined();
  expect(await app.drawing("New.excalidraw")).toBeNull();
  expect((await getTrash(app)).filter((entry: any) => entry.reason === "before-ai-edit")).toHaveLength(0);
});

test("an icon Claude places is named under it, like one from the sidebar, unless Claude says otherwise", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);

  await resultOf(claude, "create_drawing", {
    path: "Names.excalidraw",
    elements: [
      { id: "pg", type: "icon", icon: "logos:postgresql", x: 0, y: 0 },
      { id: "node", type: "icon", icon: "logos:nodejs-icon", x: 200, y: 0 },
      { id: "aws", type: "icon", icon: "logos:aws", x: 400, y: 0 },
      { id: "chime", type: "icon", icon: "logos:amazon-chime", x: 600, y: 0 },
      { id: "gh", type: "icon", icon: "devicon:github-wordmark", x: 800, y: 0 },
      { id: "gke", type: "icon", icon: "gcp:google-kubernetes-engine", x: 1000, y: 0 },
      { id: "own", type: "icon", icon: "logos:docker-icon", x: 1200, y: 0, label: "Containers" },
      { id: "bare", type: "icon", icon: "logos:redis", x: 1400, y: 0, label: "" },
    ],
  });

  const saved = live((await app.drawing("Names.excalidraw"))!.elements);
  const nameOf = (id: string) => saved.find((element) => element.id === `${id}-label`)?.text;
  expect(nameOf("pg")).toBe("PostgreSQL");
  expect(nameOf("node")).toBe("Node.js");
  expect(nameOf("aws")).toBe("AWS");
  expect(nameOf("chime")).toBe("Amazon Chime");
  expect(nameOf("gh")).toBe("GitHub");
  expect(nameOf("gke")).toBe("Google Kubernetes Engine");
  expect(nameOf("own")).toBe("Containers");
  expect(nameOf("bare")).toBeUndefined();

  const label = saved.find((element) => element.id === "pg-label");
  expect(label.fontFamily).toBe(5);
  // Grouped with its icon.
  expect(byId(saved, "pg").groupIds).toHaveLength(1);
  expect(label.groupIds).toEqual(byId(saved, "pg").groupIds);
  expect(byId(saved, "bare").groupIds).toEqual([]);
});
