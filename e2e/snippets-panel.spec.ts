import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { FROM_APP, setDrawingsFolder } from "./api";
import { openApp, saveStatus, sidebar } from "./editor";
import { expect, test, type App } from "./fixtures";
import { codeBox, expectCode, insertNote, notes, paste, snippetDialog, snippets } from "./snippets";

/** Where saved snippets live: one file each in the app's hidden folder. */
const savedDir = (dir: string) => join(dir, ".excalidraw-app", "snippets");

/** The saved snippet files in a drawings folder, parsed. */
async function savedFiles(dir: string) {
  const names = await readdir(savedDir(dir)).catch(() => [] as string[]);
  return Promise.all(names.map(async (name) => JSON.parse(await readFile(join(savedDir(dir), name), "utf8"))));
}

/** Keeps a snippet in the panel's collection, as the app's page would. */
async function keep(app: App, snippet: Record<string, string>) {
  const response = await fetch(`${app.url}/api/snippets`, {
    method: "POST",
    headers: { ...FROM_APP, "Content-Type": "application/json" },
    body: JSON.stringify(snippet),
  });
  expect(response.status).toBe(201);
  return response.json();
}

const panel = (page: Page) => page.locator(".snippets-panel");
const searchBox = (page: Page) => panel(page).getByRole("searchbox", { name: "Search snippets" });
const insertButton = (page: Page, name: string) => panel(page).getByRole("button", { name: `Insert ${name}`, exact: true });

async function openPanel(page: Page) {
  await page.getByTitle("Snippets", { exact: true }).click();
  await expect(searchBox(page)).toBeVisible();
}

/** Writes a new code snippet from the panel and saves it to the collection. */
async function createCode(page: Page, name: string, source: string, language = "TypeScript") {
  await panel(page).getByRole("button", { name: "New code snippet" }).click();
  await expect(snippetDialog(page)).toBeVisible();
  await snippetDialog(page).getByRole("textbox", { name: "Name" }).fill(name);
  await paste(codeBox(page), source);
  await snippetDialog(page).getByRole("combobox", { name: "Language" }).selectOption({ label: language });
  await snippetDialog(page).getByRole("button", { name: "Save" }).click();
  await expect(snippetDialog(page)).toBeHidden();
  await expect(insertButton(page, name)).toBeVisible();
}

test("a code snippet written in the panel is kept as a plain file, shown with its name and preview, and inserted in one click", async ({ page, app }) => {
  await openApp(page, app);
  await openPanel(page);

  await createCode(page, "Greeting", 'const greeting = "hello";');

  const [file] = await savedFiles(app.dir);
  expect(file).toMatchObject({ kind: "code", name: "Greeting", language: "typescript", source: 'const greeting = "hello";' });
  expect(typeof file.id).toBe("string");
  expect(typeof file.createdAt).toBe("string");
  // Nothing went into the drawing yet.
  expect(await snippets(app)).toHaveLength(0);
  await expect(insertButton(page, "Greeting").locator("img")).toHaveAttribute("src", /^data:image\/svg\+xml/);

  await insertButton(page, "Greeting").click();

  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [inserted] = await snippets(app);
  expect(inserted.customData.snippet).toMatchObject({ kind: "code", language: "typescript", source: 'const greeting = "hello";' });
});

test("a note in the drawing is saved to the panel from the button above it, and inserted again from there", async ({ page, app }) => {
  await openApp(page, app);
  await insertNote(page, { source: "# Idempotent\n\nSame result however often it runs." });
  await expect.poll(async () => (await notes(app)).length).toBe(1);

  await page.getByRole("button", { name: "Save to Snippets" }).click();

  await expect.poll(async () => (await savedFiles(app.dir)).length).toBe(1);
  const [file] = await savedFiles(app.dir);
  expect(file).toMatchObject({ kind: "note", name: "Idempotent", source: "# Idempotent\n\nSame result however often it runs." });
  await openPanel(page);
  await expect(insertButton(page, "Idempotent")).toBeVisible();

  await insertButton(page, "Idempotent").click();
  await expect.poll(async () => (await notes(app)).length).toBe(2);
  expect((await notes(app))[1].customData.snippet).toMatchObject({ kind: "note", source: file.source });
});

test("the panel finds snippets by name and by what they say", async ({ page, app }) => {
  await keep(app, { kind: "code", name: "Retry loop", source: "for (let attempt = 0; attempt < 3; attempt++) {}", language: "typescript", theme: "dark" });
  await keep(app, { kind: "note", name: "Queues vs topics", source: "# Queues\n\nOne consumer per message. Café.", theme: "light" });
  await keep(app, { kind: "code", name: "Select users", source: "SELECT * FROM users;", language: "sql", theme: "light" });
  await openApp(page, app);
  await openPanel(page);
  const names = panel(page).locator(".snippets-name");
  await expect(names).toHaveCount(3);

  await searchBox(page).fill("retry");
  await expect(names).toHaveText(["Retry loop"]);

  // By what it says, ignoring case and accents, every word counting.
  await searchBox(page).fill("CAFE consumer");
  await expect(names).toHaveText(["Queues vs topics"]);
  await searchBox(page).fill("from users");
  await expect(names).toHaveText(["Select users"]);
  await searchBox(page).fill("users kafka");
  await expect(names).toHaveCount(0);
  await expect(panel(page).getByText("No snippets match")).toBeVisible();

  // Typing in the search box doesn't reach the drawing.
  expect(await snippets(app)).toHaveLength(0);
  await searchBox(page).fill("");
  await expect(names).toHaveCount(3);
});

/** Picks an item from a saved snippet's actions menu. */
async function chooseAction(page: Page, name: string, action: "Edit" | "Rename" | "Delete") {
  await panel(page).getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  await panel(page).getByRole("menuitem", { name: action, exact: true }).click();
}

test("a saved snippet is renamed, edited and, after asking, deleted, and the drawing keeps its copy", async ({ page, app }) => {
  const kept = await keep(app, { kind: "code", name: "Hello", source: 'print("hello")', language: "python", theme: "dark" });
  await openApp(page, app);
  await openPanel(page);
  await insertButton(page, "Hello").click();
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [inDrawing] = await snippets(app);
  // Inserting leaves the panel open, for the next one.
  await expect(searchBox(page)).toBeVisible();

  await chooseAction(page, "Hello", "Rename");
  await panel(page).getByRole("textbox", { name: "Name" }).fill("Greeting");
  await panel(page).getByRole("button", { name: "Rename" }).click();
  await expect(insertButton(page, "Greeting")).toBeVisible();
  expect(await savedFiles(app.dir)).toEqual([expect.objectContaining({ id: kept.id, name: "Greeting", source: 'print("hello")' })]);

  const before = await insertButton(page, "Greeting").locator("img").getAttribute("src");
  await chooseAction(page, "Greeting", "Edit");
  await expect(snippetDialog(page)).toHaveAccessibleName("Edit code snippet");
  await expect(snippetDialog(page).getByRole("textbox", { name: "Name" })).toHaveValue("Greeting");
  await expectCode(page, 'print("hello")');
  await paste(codeBox(page), 'print("hello, world")');
  await snippetDialog(page).getByRole("button", { name: "Save" }).click();
  await expect(snippetDialog(page)).toBeHidden();
  await expect.poll(async () => (await savedFiles(app.dir))[0]?.source).toBe('print("hello, world")');
  await expect(insertButton(page, "Greeting").locator("img")).not.toHaveAttribute("src", before!);
  // The copy already in the drawing is as it was.
  const [still] = await snippets(app);
  expect(still.fileId).toBe(inDrawing.fileId);
  expect(still.customData.snippet.source).toBe('print("hello")');

  // Deleting asks first; cancelling keeps it.
  await chooseAction(page, "Greeting", "Delete");
  const question = panel(page).getByRole("group", { name: "Delete Greeting?" });
  await expect(question).toBeVisible();
  expect(await savedFiles(app.dir)).toHaveLength(1);
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  expect(await savedFiles(app.dir)).toHaveLength(1);

  await chooseAction(page, "Greeting", "Delete");
  await question.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(insertButton(page, "Greeting")).toBeHidden();
  expect(await savedFiles(app.dir)).toEqual([]);
  await expect(panel(page).getByText("No snippets yet")).toBeVisible();
  expect((await snippets(app))[0].customData.snippet.source).toBe('print("hello")');
});

test("saved snippets survive a restart, and each drawings folder has its own", async ({ page, app }) => {
  await keep(app, { kind: "note", name: "Definition", source: "**Latency**: time to the first byte.", theme: "light" });

  await app.restart();
  await openApp(page, app);
  await openPanel(page);
  await expect(insertButton(page, "Definition")).toBeVisible();

  const other = join(app.home, "Other");
  await mkdir(other);
  expect((await setDrawingsFolder(app, other)).status).toBe(200);
  await expect(sidebar(page).getByRole("button", { name: /Drawings folder: Other/ })).toBeVisible();
  await openPanel(page);
  await expect(panel(page).getByText("No snippets yet")).toBeVisible();
  await createCode(page, "Only here", "SELECT 1;", "SQL");
  expect((await savedFiles(other)).map((file) => file.name)).toEqual(["Only here"]);
  expect((await savedFiles(app.dir)).map((file) => file.name)).toEqual(["Definition"]);

  expect((await setDrawingsFolder(app, app.dir)).status).toBe(200);
  await expect(sidebar(page).getByRole("button", { name: /Drawings folder: Drawings/ })).toBeVisible();
  await openPanel(page);
  await expect(insertButton(page, "Definition")).toBeVisible();
  await expect(insertButton(page, "Only here")).toHaveCount(0);
});

test("a view-only tab has no Snippets panel and no way to save a snippet", async ({ page, app }) => {
  await keep(app, { kind: "code", name: "Hello", source: "echo hello", language: "bash", theme: "dark" });
  await openApp(page, app);
  await insertNote(page, { source: "# Kept" });
  await expect(saveStatus(page)).toHaveText("Saved");
  const second = await page.context().newPage();
  await openApp(second, app);
  await expect(page.getByText("this one is view-only")).toBeVisible();

  await expect(page.getByTitle("Icons", { exact: true })).toHaveCount(0);
  await expect(page.getByTitle("Snippets", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save to Snippets" })).toHaveCount(0);
  // The editing tab has it.
  await expect(second.getByTitle("Snippets", { exact: true })).toBeVisible();
});

test("only the app's own page can read or change saved snippets, and only real ones", async ({ app }) => {
  expect((await fetch(`${app.url}/api/snippets`)).status).toBe(403);
  const fromElsewhere = await fetch(`${app.url}/api/snippets`, {
    method: "POST",
    headers: { ...FROM_APP, "Content-Type": "application/json", Origin: "http://evil.example" },
    body: JSON.stringify({ kind: "code", name: "x", source: "x", language: "bash", theme: "dark" }),
  });
  expect(fromElsewhere.status).toBe(403);
  expect((await fetch(`${app.url}/api/snippets/not-an-id`, { method: "DELETE" })).status).toBe(403);

  const send = (method: string, path: string, body?: unknown) =>
    fetch(`${app.url}/api/snippets${path}`, {
      method,
      headers: { ...FROM_APP, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  expect((await send("POST", "", { kind: "code", name: " ", source: "x", language: "bash", theme: "dark" })).status).toBe(400);
  expect((await send("POST", "", { kind: "code", name: "x", source: "x", language: "cobol", theme: "dark" })).status).toBe(400);
  expect((await send("POST", "", { kind: "picture", name: "x", source: "x", theme: "dark" })).status).toBe(400);
  expect((await send("DELETE", "/..%2F..%2FUntitled")).status).toBe(404);
  expect((await send("PATCH", "/00000000-0000-0000-0000-000000000000", { name: "y" })).status).toBe(404);
  expect(await savedFiles(app.dir)).toEqual([]);
});

