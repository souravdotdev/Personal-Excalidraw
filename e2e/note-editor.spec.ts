import type { Page } from "@playwright/test";
import { FROM_APP } from "./api";
import { openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { markdownBox, newNote, noteDialog, notes, paste } from "./snippets";

/** Puts a note with exactly this Markdown in the drawing, by way of the Snippets panel, and opens it. */
async function editKept(page: Page, app: App, source: string) {
  const response = await fetch(`${app.url}/api/snippets`, {
    method: "POST",
    headers: { ...FROM_APP, "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "note", name: "Kept", source, theme: "light" }),
  });
  expect(response.status).toBe(201);
  await openApp(page, app);
  await page.getByTitle("Snippets", { exact: true }).click();
  await page.getByRole("button", { name: "Insert Kept", exact: true }).click();
  await expect.poll(async () => (await notes(app)).length).toBe(1);
  await page.getByRole("button", { name: "Edit snippet" }).click();
  await expect(noteDialog(page)).toBeVisible();
}

/** The Markdown kept in the only note of the drawing. */
const sourceOf = async (app: App): Promise<string> => (await notes(app))[0]?.customData.snippet.source;

/** Applies the dialog, and waits for the drawing's file to hold the new picture. */
async function apply(page: Page, app: App) {
  const [{ fileId }] = await notes(app);
  await noteDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(noteDialog(page)).toBeHidden();
  await expect.poll(async () => (await notes(app))[0].fileId).not.toBe(fileId);
}

/** Markdown written in ways the editor itself wouldn't write it. */
const UNTIDY = [
  "Queues",
  "======",
  "",
  "* one",
  "* __two__",
  "",
  "|a|b|",
  "|:-|--:|",
  "|1|2|",
].join("\n");

test("a note shows as rich text where it is written, and applying it untouched keeps its Markdown", async ({ page, app }) => {
  await editKept(page, app, UNTIDY);
  const box = markdownBox(page);

  await expect(box).toBeFocused();
  await expect(box.getByRole("heading", { level: 1, name: "Queues" })).toBeVisible();
  await expect(box.getByRole("listitem")).toHaveText(["one", "two"]);
  await expect(box.locator("strong")).toHaveText("two");
  await expect(box.getByRole("cell", { name: "2" })).toBeVisible();
  // The editor is the preview, and the toolbar's ticket replaces the hint.
  await expect(noteDialog(page).getByRole("img", { name: "Preview" })).toHaveCount(0);
  await expect(noteDialog(page).getByText("Markdown: headings")).toHaveCount(0);

  await noteDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(noteDialog(page)).toBeHidden();
  expect(await sourceOf(app)).toBe(UNTIDY);
});
