import { expect, type Locator, type Page } from "@playwright/test";
import { FROM_APP } from "./api";
import { openApp } from "./editor";
import type { App } from "./fixtures";

/** The live image elements in the drawing's file. */
export const images = async (app: App, path?: string) =>
  (await app.drawing(path))?.elements.filter((e) => e.type === "image" && !e.isDeleted) ?? [];

/** The live image elements that are code snippets. */
export const snippets = async (app: App, path?: string) =>
  (await images(app, path)).filter((e) => e.customData?.snippet);

/** The SVG source embedded in the drawing's file for an image element. */
export async function pictureOf(app: App, fileId: string): Promise<string> {
  const { dataURL } = (await app.drawing())!.files[fileId];
  const [header, data] = dataURL.split(",");
  expect(header).toBe("data:image/svg+xml;base64");
  return Buffer.from(data, "base64").toString("utf8");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text of each line of code in a snippet's picture, as a reader would see it. */
export const linesOf = (svg: string) =>
  [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(([, inner]) =>
    inner.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]),
  );

export const snippetDialog = (page: Page) => page.getByRole("dialog", { name: /code snippet/i });
export const editButton = (page: Page) => page.getByRole("button", { name: "Edit snippet" });
export const codeBox = (page: Page) => snippetDialog(page).getByRole("textbox", { name: "Code" });

/** Checks the code in the editor, to the last space. */
export const expectCode = (page: Page, code: string) => expect(codeBox(page)).toHaveJSProperty("textContent", code);

/** Opens the dialog for a new code snippet from the editor's menu. */
export async function newSnippet(page: Page) {
  await page.getByTestId("main-menu-trigger").click();
  await page.getByRole("button", { name: "Code snippet" }).click();
  await expect(snippetDialog(page)).toBeVisible();
}

/** Writes a code snippet in the dialog and inserts it. */
export async function insertSnippet(
  page: Page,
  { source, language, theme }: { source: string; language?: string; theme?: "Dark" | "Light" },
) {
  await newSnippet(page);
  await paste(codeBox(page), source);
  if (language) await snippetDialog(page).getByRole("combobox", { name: "Language" }).selectOption({ label: language });
  if (theme) await snippetDialog(page).getByRole("radio", { name: theme }).check();
  await snippetDialog(page).getByRole("button", { name: "Insert" }).click();
  await expect(snippetDialog(page)).toBeHidden();
}

/** The live image elements that are notes. */
export const notes = async (app: App, path?: string) =>
  (await images(app, path)).filter((e) => e.customData?.snippet?.kind === "note");

export const noteDialog = (page: Page) => page.getByRole("dialog", { name: /note$/i });
export const markdownBox = (page: Page) => noteDialog(page).getByRole("textbox", { name: "Markdown" });

/** Opens the dialog for a new note from the editor's menu. */
export async function newNote(page: Page) {
  await page.getByTestId("main-menu-trigger").click();
  await page.getByRole("button", { name: "Note", exact: true }).click();
  await expect(noteDialog(page)).toBeVisible();
}

/** Replaces what is in an editor by pasting over it, as text from elsewhere arrives. */
export async function paste(box: Locator, text: string) {
  await box.press("ControlOrMeta+a");
  await box.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, text);
}

/** Opens the app and a new note, and returns the box it is written in, once it has the cursor. */
export async function writeNote(page: Page, app: App) {
  await openApp(page, app);
  await newNote(page);
  await expect(markdownBox(page)).toBeFocused();
  return markdownBox(page);
}

/** The Markdown kept in the only note of the drawing. */
export const sourceOf = async (app: App): Promise<string> => (await notes(app))[0]?.customData.snippet.source;

/** Inserts what is open in a dialog, the first of its kind in the drawing, and returns its source once saved. */
async function insertOpen(dialog: Locator, kept: typeof snippets, app: App): Promise<string> {
  await dialog.getByRole("button", { name: "Insert" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await kept(app)).length).toBe(1);
  return (await kept(app))[0].customData.snippet.source;
}

export const insertWritten = (page: Page, app: App) => insertOpen(noteDialog(page), notes, app);
export const insertWrittenCode = (page: Page, app: App) => insertOpen(snippetDialog(page), snippets, app);

/** Puts a snippet with exactly this source in the drawing, by way of the Snippets panel, and opens it. */
export async function editKept(
  page: Page,
  app: App,
  kept: { kind: "note"; source: string } | { kind: "code"; source: string; language: string },
) {
  const response = await fetch(`${app.url}/api/snippets`, {
    method: "POST",
    headers: { ...FROM_APP, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Kept", theme: kept.kind === "note" ? "light" : "dark", ...kept }),
  });
  expect(response.status).toBe(201);
  await openApp(page, app);
  await page.getByTitle("Snippets", { exact: true }).click();
  await page.getByRole("button", { name: "Insert Kept", exact: true }).click();
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await editButton(page).click();
  await expect(kept.kind === "note" ? noteDialog(page) : snippetDialog(page)).toBeVisible();
}

/** The colour of the surface an editor's text box is written on. */
export const surfaceOf = (box: Locator) =>
  box.evaluate((element) => getComputedStyle(element.parentElement!.parentElement!).backgroundColor);

/** Writes a note in the dialog and inserts it. */
export async function insertNote(page: Page, { source, theme }: { source: string; theme?: "Dark" | "Light" }) {
  await newNote(page);
  await paste(markdownBox(page), source);
  if (theme) await noteDialog(page).getByRole("radio", { name: theme }).check();
  await noteDialog(page).getByRole("button", { name: "Insert" }).click();
  await expect(noteDialog(page)).toBeHidden();
}

/** The middle of the canvas on screen, where inserted pictures go. */
export async function canvasCentre(page: Page) {
  const canvas = (await page.locator("canvas.excalidraw__canvas.interactive").boundingBox())!;
  return { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
}

/**
 * Turns drawing coordinates into screen coordinates, given an element that was
 * just inserted in the middle of the canvas (at zoom 100%).
 */
export async function screenMapping(page: Page, inserted: { x: number; y: number; width: number; height: number }) {
  const { x, y } = await canvasCentre(page);
  const dx = x - (inserted.x + inserted.width / 2);
  const dy = y - (inserted.y + inserted.height / 2);
  return (sceneX: number, sceneY: number) => [sceneX + dx, sceneY + dy] as const;
}

/** Drops a 160×100 PNG onto the canvas at a point on screen, as if dragged from Finder. */
export async function dropPicture(page: Page, x: number, y: number) {
  const dataTransfer = await page.evaluateHandle(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 100;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#4dabf7";
    context.fillRect(0, 0, 160, 100);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], "box.png", { type: "image/png" }));
    return transfer;
  });
  await page.dispatchEvent("canvas.excalidraw__canvas.interactive", "drop", { dataTransfer, clientX: x, clientY: y });
}
