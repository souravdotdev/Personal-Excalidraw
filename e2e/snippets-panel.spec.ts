import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { openApp, saveStatus } from "./editor";
import { expect, test } from "./fixtures";
import { codeBox, insertNote, notes, snippetDialog, snippets } from "./snippets";

/** Where saved snippets live: one file each in the app's hidden folder. */
const savedDir = (dir: string) => join(dir, ".excalidraw-app", "snippets");

/** The saved snippet files in a drawings folder, parsed. */
async function savedFiles(dir: string) {
  const names = await readdir(savedDir(dir)).catch(() => [] as string[]);
  return Promise.all(names.map(async (name) => JSON.parse(await readFile(join(savedDir(dir), name), "utf8"))));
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
  await codeBox(page).fill(source);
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

