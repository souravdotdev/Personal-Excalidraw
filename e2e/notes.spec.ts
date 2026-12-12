import { readFile } from "node:fs/promises";
import { focusEditor, openApp, saveStatus } from "./editor";
import { expect, test } from "./fixtures";
import {
  editButton,
  insertNote,
  linesOf,
  markdownBox,
  noteDialog,
  notes,
  paste,
  pictureOf,
  screenMapping,
  snippetDialog,
} from "./snippets";

const LONG =
  "A queue decouples the producer from the consumer, so that either side can be slow, restart or scale without the other noticing at all.";

const NOTE = [
  "# Queues vs topics",
  "",
  LONG,
  "",
  "- **Queue**: one consumer gets each message",
  "- *Topic*: every subscriber gets it",
  "",
  "1. Produce",
  "2. Consume `ack()`",
  "",
  "> Pick by who needs the message.",
  "",
  "| | Queue | Topic |",
  "|---|---|---|",
  "| Readers | one | all |",
  "| Replay | no | yes |",
].join("\n");

/** The same note as the editor writes it, which only lays its table out anew. */
const WRITTEN = NOTE.slice(0, NOTE.indexOf("| |")) +
  [
    "|         | Queue | Topic |",
    "| ------- | ----- | ----- |",
    "| Readers | one   | all   |",
    "| Replay  | no    | yes   |",
  ].join("\n");

const words = (lines: string[]) => lines.join(" ").replace(/\s+/g, " ").trim();

test("a note with a heading, lists and a table is drawn as a tidy card that keeps its Markdown", async ({ page, app }) => {
  await openApp(page, app);

  await insertNote(page, { source: NOTE });

  await expect.poll(async () => (await notes(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [note] = await notes(app);
  expect(note.customData.snippet).toMatchObject({ kind: "note", source: WRITTEN });

  const svg = await pictureOf(app, note.fileId);
  // Its fonts travel with it: the hand-drawn one for the heading, and the body's.
  expect(svg).toMatch(/@font-face\{font-family:"Note Excalifont";src:url\(data:font\/woff2;base64,/);
  expect(svg).toMatch(/@font-face\{font-family:"Note Nunito";src:url\(data:font\/woff2;base64,/);
  expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);

  const lines = linesOf(svg).map((line) => line.trim());
  expect(lines[0]).toBe("Queues vs topics");
  // The long paragraph wraps onto more than one line, and loses no word.
  const text = words(lines);
  expect(text).toContain(LONG);
  expect(lines).not.toContain(LONG);
  // Markup is drawn, not shown.
  expect(text).toContain("• Queue: one consumer gets each message");
  expect(text).toContain("• Topic: every subscriber gets it");
  expect(text).toContain("1. Produce");
  expect(text).toContain("2. Consume ack()");
  expect(text).toContain("Pick by who needs the message.");
  expect(text).not.toMatch(/[*`|#>]/);
  // Every table cell is there, in its own place.
  for (const cell of ["Queue", "Topic", "Readers", "one", "all", "Replay", "no", "yes"]) expect(lines).toContain(cell);

  // A card of a sensible reading width.
  expect(note.customData.snippet.width).toBeGreaterThan(300);
  expect(note.customData.snippet.width).toBeLessThanOrEqual(560);
  expect(note.width).toBe(note.customData.snippet.width);
});

test("a note is edited from its Edit button or a double-click, as one undo step", async ({ page, app }) => {
  await openApp(page, app);
  await insertNote(page, { source: "# Cache\n\nKeeps answers close." });
  await expect.poll(async () => (await notes(app)).length).toBe(1);
  const [before] = await notes(app);

  await editButton(page).click();
  await expect(noteDialog(page)).toHaveAccessibleName("Edit note");
  await expect(markdownBox(page).getByRole("heading", { name: "Cache" })).toBeVisible();
  await paste(markdownBox(page), "# Cache\n\nKeeps answers close.\n\n- fast\n- small");
  await expect(markdownBox(page).getByRole("listitem")).toHaveText(["fast", "small"]);
  await noteDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(noteDialog(page)).toBeHidden();

  await expect.poll(async () => (await notes(app))[0]?.customData.snippet.source).toContain("- small");
  const [after] = await notes(app);
  expect(await notes(app)).toHaveLength(1);
  expect(after.id).toBe(before.id);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
  expect(after.height).toBeGreaterThan(before.height);
  expect(words(linesOf(await pictureOf(app, after.fileId)))).toContain("• fast • small");

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await notes(app))[0]?.fileId).toBe(before.fileId);
  expect((await notes(app))[0].customData.snippet.source).toBe("# Cache\n\nKeeps answers close.");

  // Double-clicking opens the note, not the code editor and not a crop.
  const toScreen = await screenMapping(page, before);
  await focusEditor(page);
  await page.mouse.dblclick(...toScreen(before.x + before.width / 2, before.y + before.height / 2));
  await expect(noteDialog(page)).toHaveAccessibleName("Edit note");
  await expect(snippetDialog(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(noteDialog(page)).toBeHidden();
  expect((await notes(app))[0].fileId).toBe(before.fileId);
});

test("raw HTML in a note is drawn as plain text and does nothing", async ({ page, app }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await openApp(page, app);
  const html = '<b>bold?</b> <img src=x onerror="alert(1)"> <script>alert(2)</script>';

  await insertNote(page, { source: `Hello ${html}\n\n<div style="color:red">block</div>` });

  await expect.poll(async () => (await notes(app)).length).toBe(1);
  const svg = await pictureOf(app, (await notes(app))[0].fileId);
  const text = words(linesOf(svg));
  expect(text).toContain(`Hello ${html}`);
  expect(text).toContain('<div style="color:red">block</div>');
  // None of it is markup in the picture.
  expect(svg).not.toMatch(/<(b|img|script|div)\b/);
  expect(svg).not.toMatch(/<[a-z][^<>]*\son\w+=/i);
  expect(dialogs).toEqual([]);
});

test("characters a picture can't hold are drawn as spaces, so the note still loads", async ({ page, app }) => {
  await openApp(page, app);

  await insertNote(page, { source: "before\u0001after \u001f end￿" });

  await expect.poll(async () => (await notes(app)).length).toBe(1);
  const svg = await pictureOf(app, (await notes(app))[0].fileId);
  const parsed = await page.evaluate(
    (source) => new DOMParser().parseFromString(source, "image/svg+xml").getElementsByTagName("parsererror").length,
    svg,
  );
  expect(parsed).toBe(0);
  expect(words(linesOf(svg))).toBe("before after end");
});

test("a note in other alphabets carries fonts for them, and a Latin one carries only what it needs", async ({ page, app }) => {
  await openApp(page, app);
  /** The character ranges of the fonts inside a picture. */
  const ranges = (svg: string) => [...svg.matchAll(/unicode-range:([^;}]+)/g)].map((match) => match[1]).join(",");

  await insertNote(page, { source: "Plain text — “quoted” and `code`" });
  await expect.poll(async () => (await notes(app)).length).toBe(1);
  const latin = ranges(await pictureOf(app, (await notes(app))[0].fileId));
  expect(latin).not.toContain("U+0400-045F");

  await insertNote(page, { source: "Привет, **Żółw** and `λ → ψ`" });
  await expect.poll(async () => (await notes(app)).length).toBe(2);
  const svg = await pictureOf(app, (await notes(app))[1].fileId);
  // Cyrillic, Latin Extended (Ż) and, in the code font, Greek.
  expect(ranges(svg)).toContain("U+0400-045F");
  expect(ranges(svg)).toContain("U+0100-02BA");
  expect(ranges(svg)).toContain("U+0370-0377");
});

test("a note survives a reload, copy, duplicate and export", async ({ page, app, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // Without the native save dialog, which a test can't operate, the editor downloads the file.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await openApp(page, app);
  await insertNote(page, { source: "## Idempotent\n\nSame result **however often** it runs.", theme: "Dark" });
  await expect.poll(async () => (await notes(app)).length).toBe(1);

  await page.keyboard.press("ControlOrMeta+d");
  await expect.poll(async () => (await notes(app)).length).toBe(2);
  await page.keyboard.press("ControlOrMeta+c");
  await page.mouse.move(400, 650);
  await page.keyboard.press("ControlOrMeta+v");
  await expect.poll(async () => (await notes(app)).length).toBe(3);
  await expect(saveStatus(page)).toHaveText("Saved");
  for (const note of await notes(app)) {
    expect(note.customData.snippet).toMatchObject({ kind: "note", theme: "dark", source: expect.stringContaining("Idempotent") });
  }

  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await notes(app)).toHaveLength(3);
  const [note] = await notes(app);

  await page.keyboard.press("ControlOrMeta+Shift+e");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to SVG" }).click();
  const exported = await readFile(await (await download).path(), "utf8");
  expect(exported).toContain((await app.drawing())!.files[note.fileId].dataURL);
});

test("a view-only tab offers no way to add a note", async ({ page, app }) => {
  await openApp(page, app);
  const second = await page.context().newPage();
  await openApp(second, app);
  await expect(page.getByText("this one is view-only")).toBeVisible();

  await page.getByTestId("main-menu-trigger").click();
  await expect(page.getByRole("button", { name: "Export image..." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Note", exact: true })).toHaveCount(0);
});

test("the licences of the fonts inside notes are served beside them", async ({ app }) => {
  for (const font of ["Excalifont", "Nunito", "JetBrainsMono"]) {
    const response = await fetch(`${app.url}/fonts/note/${font}-OFL.txt`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("SIL OPEN FONT LICENSE Version 1.1");
  }
});
