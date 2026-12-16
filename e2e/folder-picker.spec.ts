// Choosing the folder drawings are kept in, from the app.
import { access, mkdir, readdir, rename, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  browse,
  drawingWith,
  getDrawingsFolder,
  getTrash,
  getTree,
  makeFolder,
  setDrawingsFolder,
  trashed,
} from "./api";
import { breakSaving } from "./saving-failure";
import { drawRectangle, entry, expectOpen, focusEditor, openApp, saveStatus, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";
import { callTool, connectOverHttp, resultOf } from "./mcp";

const folderButton = (page: Page) => sidebar(page).getByRole("button", { name: /^Drawings folder:/ });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Choose drawings folder" });
const folderList = (page: Page) => dialog(page).getByRole("list", { name: "Folders" });
const names = async (page: Page) => (await folderList(page).getByRole("listitem").allInnerTexts()).map((t) => t.trim());

async function openDialog(page: Page) {
  await folderButton(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole("navigation", { name: "Location" })).toBeVisible();
}

/** Goes into a folder of the list. */
async function enter(page: Page, name: string) {
  await folderList(page).getByRole("button", { name, exact: true }).click();
  await expect(dialog(page).getByRole("navigation", { name: "Location" }).locator("[aria-current=location]")).toHaveText(name);
}

const useThisFolder = (page: Page) => dialog(page).getByRole("button", { name: "Use this folder" });

/** A folder next to the app's own, with one drawing in it. */
async function otherFolder(app: App, name = "Other", drawing = "Existing.excalidraw") {
  await mkdir(join(app.home, name), { recursive: true });
  await app.write(join("..", name, drawing), drawingWith("existing"));
  return join(app.home, name);
}

/** Resolves once the app sees that a folder is gone, which Docker tells it a moment late. */
const seenGone = (app: App, path: string) => expect.poll(async () => (await browse(app, path)).status).toBe(404);

/** Renames a drawings folder in use, once the app has finished setting up its history there. */
async function renameInUse(app: App, from: string, to: string) {
  await expect.poll(() => access(join(from, ".excalidraw-app", ".gitignore")).then(() => true, () => false)).toBe(true);
  await rename(from, to);
  await seenGone(app, from);
}

test("the dialog lists the sub-folders where the drawings are, and hides dot-folders and files", async ({ page, app }) => {
  await mkdir(join(app.home, "Projects"));
  await mkdir(join(app.home, ".config"));
  await mkdir(join(app.home, "Notes"));
  await app.write(join("..", "readme.txt"), "x");
  await openApp(page, app);

  await expect(folderButton(page)).toContainText("Drawings");
  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Up" }).click();

  await expect.poll(() => names(page)).toEqual(["Drawings", "Notes", "Projects"]);
  // At the top of what can be seen, there is no further up.
  await expect(dialog(page).getByRole("button", { name: "Up" })).toBeDisabled();
});

test("choosing a folder switches the tree, and what is drawn next is saved there", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("old"));
  await trashed(app, DEFAULT_DRAWING);
  const other = await otherFolder(app);
  await openApp(page, app);

  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Up" }).click();
  await enter(page, "Other");
  await useThisFolder(page).click();

  await expect(dialog(page)).toBeHidden();
  await expect(folderButton(page)).toContainText("Other");
  await expectOpen(page, "Existing.excalidraw");
  await expect(entry(page, DEFAULT_DRAWING)).toBeHidden();
  await focusEditor(page);
  await drawRectangle(page);
  await expect.poll(async () => (await app.drawing(join("..", "Other", "Existing.excalidraw")))?.elements.length).toBe(2);
  await sidebar(page).getByRole("button", { name: "New drawing" }).click();
  await sidebar(page).getByRole("textbox", { name: "Name" }).fill("Fresh");
  await sidebar(page).getByRole("textbox", { name: "Name" }).press("Enter");
  await expectOpen(page, "Fresh.excalidraw");
  expect(await readdir(other)).toContain("Fresh.excalidraw");
  // The old folder, and its trash, stay as they were; the trash now belongs to the new folder.
  expect(await readdir(app.dir)).not.toContain("Fresh.excalidraw");
  expect(await getTrash(app)).toEqual([]);
  expect((await getTree(app)).map((node: { path: string }) => node.path)).toEqual(["Existing.excalidraw", "Fresh.excalidraw"]);
});

test("an empty folder gets a drawing to start with", async ({ page, app }) => {
  await mkdir(join(app.home, "Empty"));
  await openApp(page, app);

  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Up" }).click();
  await enter(page, "Empty");
  await useThisFolder(page).click();

  await expectOpen(page, DEFAULT_DRAWING);
  expect(await readdir(join(app.home, "Empty"))).toContain(DEFAULT_DRAWING);
});

test("a folder can be made from the dialog, and is entered", async ({ page, app }) => {
  await openApp(page, app);
  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Up" }).click();

  await dialog(page).getByRole("button", { name: "New folder" }).click();
  await dialog(page).getByRole("textbox", { name: "Folder name" }).fill("Sketches");
  await dialog(page).getByRole("button", { name: "Create" }).click();

  await expect(dialog(page).getByRole("navigation", { name: "Location" }).locator("[aria-current=location]")).toHaveText("Sketches");
  expect((await readdir(app.home)).sort()).toEqual(["Drawings", "Sketches"]);
  await useThisFolder(page).click();
  await expect(folderButton(page)).toContainText("Sketches");
});

test("a folder listing that arrives late doesn't close the new-folder form, nor make the folder in the wrong place", async ({ page, app }) => {
  await openApp(page, app);
  await openDialog(page);
  // The listing "Up" asks for takes a while.
  await page.route(/\/api\/browse\?/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await dialog(page).getByRole("button", { name: "Up" }).click();

  await dialog(page).getByRole("button", { name: "New folder" }).click();
  await dialog(page).getByRole("textbox", { name: "Folder name" }).fill("Sketches");
  await dialog(page).getByRole("button", { name: "Create" }).click();

  await expect(dialog(page).getByRole("navigation", { name: "Location" }).locator("[aria-current=location]")).toHaveText("Sketches");
  expect((await readdir(app.home)).sort()).toEqual(["Drawings", "Sketches"]);
});

test("a name that is taken or not a plain name is explained in the dialog", async ({ page, app }) => {
  await openApp(page, app);
  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Up" }).click();

  await dialog(page).getByRole("button", { name: "New folder" }).click();
  await dialog(page).getByRole("textbox", { name: "Folder name" }).fill("Drawings");
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("already exists");

  await dialog(page).getByRole("textbox", { name: "Folder name" }).fill(".hidden");
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("start with a dot");
  expect((await readdir(app.home)).sort()).toEqual(["Drawings"]);
});

test("the choice survives a restart of the container", async ({ page, app }) => {
  const other = await otherFolder(app);
  expect((await setDrawingsFolder(app, other)).status).toBe(200);

  await app.restart();

  expect(await (await getDrawingsFolder(app)).json()).toMatchObject({ path: other, name: "Other" });
  expect((await getTree(app)).map((node: { path: string }) => node.path)).toEqual(["Existing.excalidraw"]);
  await openApp(page, app);
  await expect(folderButton(page)).toContainText("Other");
  await expectOpen(page, "Existing.excalidraw");
});

test("a chosen folder that is gone falls back to the starting folder, and says so", async ({ page, app }) => {
  const other = await otherFolder(app);
  await setDrawingsFolder(app, other);
  await renameInUse(app, other, join(app.home, "Elsewhere"));

  await app.restart();

  const folder = await (await getDrawingsFolder(app)).json();
  expect(folder.path).toBe(app.dir);
  expect(folder.notice).toContain(other);
  await openApp(page, app);
  const notice = page.getByRole("status").filter({ hasText: "is no longer there" });
  await expect(notice).toContainText(other);
  await expect(folderButton(page)).toContainText("Drawings");
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toBeHidden();
});

test("a drawings folder renamed while the app runs is named in the error, and can be chosen again", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await renameInUse(app, app.dir, join(app.home, "Renamed"));

  await sidebar(page).getByRole("button", { name: "New folder" }).click();
  await sidebar(page).getByRole("textbox", { name: "Name" }).fill("DBMS");
  await sidebar(page).getByRole("textbox", { name: "Name" }).press("Enter");
  await expect(sidebar(page).getByRole("alert")).toContainText(`Your drawings folder, ${app.dir}, is no longer there`);

  await openDialog(page);
  await expect(dialog(page).getByRole("status")).toContainText(app.dir);
  await expect.poll(() => names(page)).toEqual(["Renamed"]);
  await enter(page, "Renamed");
  await expect(dialog(page).getByRole("status")).toBeHidden();
  await useThisFolder(page).click();

  await expect(folderButton(page)).toContainText("Renamed");
  await expectOpen(page, DEFAULT_DRAWING);
  // Nothing was made where the folder used to be.
  expect(await readdir(app.home)).toEqual(["Renamed"]);
});

test("the app opened without its drawings folder says which one is gone, and another can be chosen", async ({ page, app }) => {
  await otherFolder(app);
  await renameInUse(app, app.dir, join(app.home, "Renamed"));
  await page.goto(app.url);

  // The history may have an alert of its own.
  const alert = page.getByRole("main").getByRole("alert").filter({ hasText: "Couldn't open your drawings" });
  await expect(alert).toContainText(`Your drawings folder, ${app.dir}, is no longer there`);
  await openDialog(page);
  await enter(page, "Other");
  await useThisFolder(page).click();

  await expectOpen(page, "Existing.excalidraw");
});

test("a second tab follows the switch", async ({ page: first, app }) => {
  await otherFolder(app);
  await openApp(first, app);
  const second = await first.context().newPage();
  await openApp(second, app);
  await expect(folderButton(second)).toBeVisible();

  expect((await setDrawingsFolder(app, join(app.home, "Other"))).status).toBe(200);

  for (const page of [first, second]) {
    await expect(entry(page, "Existing.excalidraw")).toBeVisible();
  }
  await expectOpen(second, "Existing.excalidraw");
  // The tab that wasn't editing follows too, on its own.
  await expect(first.getByText("this one is view-only")).toBeVisible();
  await expectOpen(first, "Existing.excalidraw");
  await expect(entry(first, DEFAULT_DRAWING)).toBeHidden();
});

test("the tab that chooses keeps its drawing when the announcement comes back, and the other follows", async ({ page: first, app }) => {
  await otherFolder(app);
  await openApp(first, app);
  const second = await first.context().newPage();
  await openApp(second, app);

  await openDialog(second);
  await dialog(second).getByRole("button", { name: "Up" }).click();
  await enter(second, "Other");
  await useThisFolder(second).click();

  await expectOpen(second, "Existing.excalidraw");
  await expectOpen(first, "Existing.excalidraw");
  // Drawing in the second tab isn't thrown away by the announcement coming back to it.
  await focusEditor(second);
  await drawRectangle(second);
  await expect(saveStatus(second)).toHaveText("Saved");
  expect((await app.drawing(join("..", "Other", "Existing.excalidraw")))?.elements).toHaveLength(2);
});

test("Claude's list_drawings follows the switch", async ({ app }) => {
  await app.write("Mine.excalidraw", drawingWith("mine"));
  await otherFolder(app);
  const claude = await connectOverHttp(app);
  expect((await resultOf(claude, "list_drawings")).drawings).toEqual(["Mine.excalidraw"]);

  await setDrawingsFolder(app, join(app.home, "Other"));

  expect(await resultOf(claude, "list_drawings")).toEqual({ folders: [], drawings: ["Existing.excalidraw"] });
  expect((await callTool(claude, "read_drawing", { path: "Mine.excalidraw" })).isError).toBe(true);
});

test("a drawing that can't be saved keeps the folder from being switched, and says why", async ({ page, app }) => {
  await otherFolder(app);
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  await breakSaving(app);
  await drawRectangle(page);
  await expect(saveStatus(page)).toContainText("Failed");

  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Up" }).click();
  await enter(page, "Other");
  await useThisFolder(page).click();

  await expect(dialog(page).getByRole("alert")).toContainText("Couldn't save");
  expect((await (await getDrawingsFolder(app)).json()).path).toBe(app.dir);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expectOpen(page, DEFAULT_DRAWING);
});

test("a view-only tab has no way to change the folder", async ({ page: first, app }) => {
  await openApp(first, app);
  const second = await first.context().newPage();
  await openApp(second, app);

  await expect(first.getByText("this one is view-only")).toBeVisible();
  await expect(folderButton(first)).toBeHidden();
  await expect(folderButton(second)).toBeVisible();
});

test("the folder button names the folder and has a sensible accessible name", async ({ page, app }) => {
  await openApp(page, app);

  await expect(sidebar(page).getByRole("button", { name: "Drawings folder: Drawings" })).toHaveAttribute("title", app.dir);
  await openDialog(page);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toBeHidden();
});

// What may be browsed, created and chosen.

test("browsing starts where the drawings are and shows the root", async ({ app }) => {
  const listing = await (await browse(app)).json();

  expect(listing).toEqual({ path: app.dir, root: app.home, parent: app.home, folders: [] });
  expect((await (await browse(app, app.home)).json()).parent).toBeNull();
});

test("browsing starts at the nearest folder above when the drawings folder is gone", async ({ app }) => {
  const deep = join(app.home, "Work", "Boards");
  await mkdir(deep, { recursive: true });
  await setDrawingsFolder(app, deep);

  await renameInUse(app, deep, join(app.home, "Elsewhere"));
  expect(await (await browse(app)).json()).toEqual({
    path: join(app.home, "Work"),
    root: app.home,
    parent: app.home,
    folders: [],
    missing: deep,
  });

  await rm(join(app.home, "Work"), { recursive: true });
  await seenGone(app, join(app.home, "Work"));
  expect(await (await browse(app)).json()).toMatchObject({ path: app.home, parent: null, missing: deep });
  // A folder asked for by name is still not swapped for another.
  expect((await browse(app, deep)).status).toBe(404);
});

test("folders are listed by name, and only names", async ({ app }) => {
  for (const name of ["b", "A", ".hidden", "10", "9"]) await mkdir(join(app.dir, name));
  await app.write("file.txt", "x");
  await app.write("Drawing.excalidraw", drawingWith("a"));

  const { folders } = await (await browse(app, app.dir)).json();

  expect(folders).toEqual(["9", "10", "A", "b"].map((name) => ({ name, path: join(app.dir, name) })));
});

test("a symlink to a folder inside the root is listed; one that leaves it is not", async ({ app }) => {
  await mkdir(join(app.dir, "real"));
  await symlink(join(app.dir, "real"), join(app.dir, "inside"));
  await symlink("/tmp", join(app.dir, "outside"));
  await symlink(join(app.dir, "missing"), join(app.dir, "dangling"));

  const { folders } = await (await browse(app, app.dir)).json();

  expect(folders.map((f: { name: string }) => f.name)).toEqual(["inside", "real"]);
});

const outside = (app: App): [string, string][] => [
  ["parent traversal", `${app.dir}/../../etc`],
  ["traversal that stays inside the root", `${app.dir}/../Drawings`],
  ["a dot segment", `${app.dir}/./x`],
  ["the root's parent", join(app.home, "..")],
  ["slash", "/"],
  ["an absolute path outside the root", "/etc"],
  ["a sibling that shares the root's name as a prefix", `${app.home}-evil`],
  ["a relative path", "Drawings"],
  ["a doubled slash", `${app.home}//Drawings`],
  ["a hidden folder", join(app.home, ".config")],
  ["a hidden folder deeper down", join(app.dir, ".excalidraw-app", "trash")],
  ["a NUL", `${app.dir}\0/x`],
  ["nothing", ""],
];

test("paths outside the root, or hidden, are refused for browsing, creating and choosing", async ({ app }) => {
  await mkdir(join(app.home, ".config"));
  for (const [what, path] of outside(app)) {
    expect((await browse(app, path)).status, `browse ${what}`).toBe(400);
    expect((await makeFolder(app, path, "x")).status, `create in ${what}`).toBe(400);
    expect((await setDrawingsFolder(app, path)).status, `choose ${what}`).toBe(400);
  }
  expect((await setDrawingsFolder(app, undefined)).status).toBe(400);
  expect((await setDrawingsFolder(app, 7)).status).toBe(400);
  expect((await getDrawingsFolder(app).then((r) => r.json())).path).toBe(app.dir);
  expect(await readdir(app.home)).not.toContain("x");
});

test("a symlink that leads out of the root can't be browsed, created in or chosen", async ({ app }) => {
  await symlink("/tmp", join(app.dir, "out"));
  await mkdir(join(app.dir, ".hid"));
  await mkdir(join(app.dir, "real"));
  await symlink(join(app.dir, ".hid"), join(app.dir, "into-hidden"));
  const link = join(app.dir, "out");

  for (const path of [link, join(link, "deeper"), join(app.dir, "into-hidden")]) {
    expect((await browse(app, path)).status, path).toBe(400);
    expect((await makeFolder(app, path, "x")).status, path).toBe(400);
    expect((await setDrawingsFolder(app, path)).status, path).toBe(400);
  }
  expect((await readdir("/tmp")).includes("x")).toBe(false);
});

test("a folder is made only with a plain name, and never replaces anything", async ({ app }) => {
  for (const name of ["", " ", ".x", "a/b", "..", "a\0b", 3, null]) {
    expect((await makeFolder(app, app.home, name)).status, JSON.stringify(name)).toBe(400);
  }
  await mkdir(join(app.home, "Taken"));

  expect((await makeFolder(app, app.home, "Taken")).status).toBe(409);
  expect((await makeFolder(app, join(app.home, "Missing"), "x")).status).toBe(404);
  const made = await makeFolder(app, app.home, "Fresh");
  expect(made.status).toBe(201);
  expect(await made.json()).toEqual({ path: join(app.home, "Fresh") });
  expect((await readdir(app.home)).sort()).toEqual(["Drawings", "Fresh", "Taken"]);
});

test("only a folder can be browsed or chosen", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));

  expect((await browse(app, join(app.dir, "a.excalidraw"))).status).toBe(404);
  expect((await setDrawingsFolder(app, join(app.dir, "a.excalidraw"))).status).toBe(404);
  expect((await setDrawingsFolder(app, join(app.dir, "nowhere"))).status).toBe(404);
});

test("the root itself can be chosen, and a path with a trailing slash means the same folder", async ({ app }) => {
  await mkdir(join(app.home, "Other"));

  const set = await setDrawingsFolder(app, `${app.home}/Other/`);

  expect((await set.json()).path).toBe(join(app.home, "Other"));
  expect((await setDrawingsFolder(app, app.home)).status).toBe(200);
});

test("the picker's routes answer only the app's own page", async ({ app }) => {
  for (const request of [
    browse(app, app.dir, {}),
    getDrawingsFolder(app, {}),
    fetch(`${app.url}/api/browse/folder`, { method: "POST", body: JSON.stringify({ parent: app.home, name: "x" }) }),
    fetch(`${app.url}/api/drawings-folder`, { method: "PUT", body: JSON.stringify({ path: app.home }) }),
  ]) {
    expect((await request).status).toBe(403);
  }
  expect(await readdir(app.home)).toEqual(["Drawings"]);
});

test("the picker's routes keep the Host and Origin guard", async ({ app }) => {
  const headers = { "X-Excalidraw-App": "1", "Content-Type": "application/json" };
  const put = (extra: Record<string, string>) =>
    fetch(`${app.url}/api/drawings-folder`, { method: "PUT", headers: { ...headers, ...extra }, body: JSON.stringify({ path: app.home }) });

  expect((await put({ Origin: "https://evil.example" })).status).toBe(403);
  expect((await put({ Origin: app.url })).status).toBe(200);
});
