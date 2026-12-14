import type { Locator, Page } from "@playwright/test";
import { openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";
import {
  editKept,
  insertWritten as insert,
  markdownBox,
  newNote,
  noteDialog,
  notes,
  paste,
  pictureOf,
  sourceOf,
  surfaceOf,
  writeNote as write,
} from "./snippets";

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
  await editKept(page, app, { kind: "note", source: UNTIDY });
  const box = markdownBox(page);

  await expect(box).toBeFocused();
  await expect(box.getByRole("heading", { level: 1, name: "Queues" })).toBeVisible();
  await expect(box.getByRole("listitem")).toHaveText(["one", "two"]);
  await expect(box.locator("strong")).toHaveText("two");
  await expect(box.getByRole("cell", { name: "2" })).toBeVisible();
  // The editor is the preview, and the toolbar stands in for a hint about Markdown.
  await expect(noteDialog(page).getByRole("img", { name: "Preview" })).toHaveCount(0);
  await expect(noteDialog(page).getByText("Markdown: headings")).toHaveCount(0);

  await noteDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(noteDialog(page)).toBeHidden();
  expect(await sourceOf(app)).toBe(UNTIDY);
});

/** Everything Markdown and the card can show that a careless editor would lose. */
const DELICATE = [
  "Intro",
  "",
  "| Name | Price | Note |",
  "| :--- | ----: | :--: |",
  "| `a\\|b` | 10    | <br> |",
  "",
  "- one",
  "  - two",
  "    1. three",
  "- [ ] open",
  "- [x] done",
  "",
  'See [the docs](https://example.com/a_b "Docs") and [this][ref], in snake_case.',
  "",
  "![a cat](cat.png) [![badge](badge.png)](https://example.com)",
  "",
  'Hello <b>bold?</b> <img src=x onerror="alert(1)"> &amp;lt;',
  "",
  "<div>",
  "*not italic* a_b",
  "</div>",
  "",
  "````",
  "```",
  "````",
  "",
  "\\# not a heading",
  "",
  "[ref]: https://example.com/ref",
].join("\n");

test("editing a note loses none of its table, lists, links, pictures or HTML", async ({ page, app }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await editKept(page, app, { kind: "note", source: DELICATE });
  const box = markdownBox(page);
  // HTML is text in the editor too, and none of it is an element.
  await expect(box).toContainText('Hello <b>bold?</b> <img src=x onerror="alert(1)">');
  await expect(box.locator("b, img[src], div[style]")).toHaveCount(0);

  await box.getByText("Intro").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" added");
  await apply(page, app);

  const source = await sourceOf(app);
  for (const line of [
    "Intro added",
    "| :---",
    "`a\\|b`",
    "<br>",
    "- one\n  - two\n    1. three",
    "- [ ] open\n- [x] done",
    '[the docs](https://example.com/a_b "Docs")',
    "[this](https://example.com/ref)",
    "snake_case",
    "![a cat](cat.png) [![badge](badge.png)](https://example.com)",
    'Hello <b>bold?</b> <img src=x onerror="alert(1)"> &amp;lt;',
    "<div>\n*not italic* a_b\n</div>",
    "````\n```\n````",
    "\\# not a heading",
    "[ref]: https://example.com/ref",
  ]) {
    expect(source).toContain(line);
  }
  // The columns keep their alignment.
  expect(source).toMatch(/\| :-+ \| -+: \| :-+: \|/);
  expect(dialogs).toEqual([]);
});

/** How far down the card each line of a Note's picture sits. */
const heights = async (app: App) =>
  [...(await pictureOf(app, (await notes(app))[0].fileId)).matchAll(/<text><tspan x="[^"]+" y="([^"]+)"[^>]*>([^<]*)</g)];

/** Lists whose items stand apart, each written the way its kind can be. */
const LOOSE = [
  "- one\n\n- two",
  "1. three\n\n2. four",
  "- [ ] five\n\n- [ ] six",
  "- seven\n\n- [ ] eight",
  "Then",
  "- nine\n\n  - ten",
].join("\n\n");

test("editing a note keeps its loose lists loose, on the card as where it is written", async ({ page, app }) => {
  await editKept(page, app, { kind: "note", source: LOOSE });
  const box = markdownBox(page);
  /** The space between an item's words and the next item's. */
  const space = async (above: string, below: string) => {
    const upper = (await box.getByText(above, { exact: true }).boundingBox())!;
    const lower = (await box.getByText(below, { exact: true }).boundingBox())!;
    return Math.round(lower.y - upper.y - upper.height);
  };
  const before = (await heights(app)).map(([, y, words]) => [words, y]);
  // As far apart as blocks are, not as the items of a tight list.
  expect(await space("one", "two")).toBeGreaterThanOrEqual(8);
  expect(await space("three", "four")).toBeGreaterThanOrEqual(8);

  await box.getByText("Then").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await apply(page, app);

  expect(await sourceOf(app)).toBe(LOOSE.replace("Then", "Then!"));
  const after = (await heights(app)).map(([, y, words]) => [words.replace("Then!", "Then"), y]);
  expect(after).toEqual(before);
});

test("Markdown shortcuts and the usual keys format as they are typed", async ({ page, app }) => {
  const box = await write(page, app);
  const type = (text: string) => page.keyboard.type(text);
  const press = (key: string) => page.keyboard.press(key);

  await type("# Title");
  await press("Enter");
  await press("ControlOrMeta+b");
  await type("bold");
  await press("ControlOrMeta+b");
  await type(" ");
  await press("ControlOrMeta+i");
  await type("slanted");
  await press("ControlOrMeta+i");
  // Markdown has no underline.
  await press("ControlOrMeta+u");
  await type(" plain");
  await press("Enter");
  await type("- first");
  await press("Enter");
  await press("Tab");
  await type("nested");
  await press("Enter");
  await press("Shift+Tab");
  await type("second");
  await press("Enter");
  await press("Enter");
  await type("[ ] ship it");

  await expect(box.getByRole("heading", { level: 1, name: "Title" })).toBeVisible();
  await expect(box.locator("u")).toHaveCount(0);
  await box.getByRole("checkbox").check();

  expect(await insert(page, app)).toBe(
    // The bullets and the task are one list in Markdown.
    ["# Title", "**bold** *slanted* plain", "- first\n  - nested\n- second\n- [x] ship it"].join("\n\n"),
  );
});

test("a numbered item keeps the heading, quote or checkbox it starts with", async ({ page, app }) => {
  const box = await write(page, app);
  await paste(box, "1. # Head\n2. > quoted\n3. [x] ticked");

  await expect(box.getByRole("listitem").getByRole("heading", { level: 1, name: "Head" })).toBeVisible();
  await expect(box.locator("li blockquote")).toHaveText("quoted");
  // A numbered item has no checkbox to tick: the card shows it as typed.
  await expect(box.getByRole("listitem").last()).toHaveText("[x] ticked");
  await box.getByText("quoted").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  expect(await insert(page, app)).toBe("1. # Head\n2. > quoted!\n3. \\[x\\] ticked");
});

test("pasted Markdown turns into formatted text", async ({ page, app }) => {
  const box = await write(page, app);
  const markdown = [
    "## Heading",
    "> quoted",
    "```\nlet a = 1;\n```",
    "---",
    "| a   | b   |\n| --- | --- |\n| 1   | 2   |",
    "- [x] done",
  ].join("\n\n");

  await paste(box, markdown);

  await expect(box.getByRole("heading", { level: 2, name: "Heading" })).toBeVisible();
  await expect(box.locator("blockquote")).toHaveText("quoted");
  await expect(box.locator("pre")).toHaveText("let a = 1;");
  await expect(box.getByRole("separator")).toBeVisible();
  await expect(box.getByRole("table")).toBeVisible();
  await expect(box.getByRole("checkbox")).toBeChecked();
  expect(await insert(page, app)).toBe(markdown);
});

test("the editor keeps its keys, undo and clipboard from the drawing, and its links closed", async ({ page, app, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const box = await write(page, app);

  await page.keyboard.type("r o ");
  await paste(box, "[a link](https://example.com/away)");
  await box.getByText("a link").click();
  await box.getByText("a link").click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("Delete");
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toContain(app.url);

  await page.keyboard.press("Escape");
  await expect(noteDialog(page)).toBeHidden();
  await expect(saveStatus(page)).toHaveText("Saved");
  expect((await app.drawing())?.elements ?? []).toEqual([]);
});

test("an empty note can't be inserted, and one that is too long is reported and kept", async ({ page, app }) => {
  const box = await write(page, app);
  const insertButton = noteDialog(page).getByRole("button", { name: "Insert" });
  await expect(insertButton).toBeDisabled();
  await page.keyboard.type("x");
  await expect(insertButton).toBeEnabled();
  await page.keyboard.press("Backspace");
  await expect(insertButton).toBeDisabled();

  await paste(box, Array.from({ length: 600 }, (_, index) => `line ${index}`).join("\n\n"));
  await insertButton.click();

  await expect(noteDialog(page).getByRole("alert")).toContainText("too long");
  await expect(box).toContainText("line 599");
  expect((await app.drawing())?.elements ?? []).toEqual([]);
});

test("a note whose card would show no words can't be inserted, though a divider can", async ({ page, app }) => {
  const box = await write(page, app);
  const insertButton = noteDialog(page).getByRole("button", { name: "Insert" });
  // Each is typed as its shortcut, into a note emptied first, and given only space.
  for (const [shortcut, shown, ...keys] of [
    ["- ", "ul li", "Space", "Space"],
    ["1. ", "ol li", "Space"],
    ["[ ] ", 'ul[data-type="taskList"] li', "Space"],
    ["> ", "blockquote", "Shift+Enter"],
    ["``` ", "pre", "Enter"],
    ["``` ", "pre", "Space", "Tab"],
    ["# ", "h1", "Space"],
  ]) {
    await box.press("ControlOrMeta+a");
    await box.press("Backspace");
    await page.keyboard.type(shortcut);
    for (const key of keys) await page.keyboard.press(key);
    await expect(box.locator(shown)).toHaveCount(1);
    await expect(insertButton, `${shortcut}then ${keys}`).toBeDisabled();
  }

  // Neither has words, but only the divider is something to see.
  await paste(box, "---");
  await expect(insertButton).toBeEnabled();
  await paste(box, "|  |\n|---|\n|  |");
  await expect(box.getByRole("table")).toBeVisible();
  await expect(insertButton).toBeDisabled();
});

test("the writing surface follows the card's theme, inside a dark dialog", async ({ page, app }) => {
  const box = await write(page, app);
  const dialog = () => noteDialog(page).evaluate((element) => getComputedStyle(element).backgroundColor);
  const around = await dialog();

  // The card's own colours.
  expect(await surfaceOf(box)).toBe("rgb(18, 18, 18)");
  await noteDialog(page).getByRole("radio", { name: "Light" }).check();
  expect(await surfaceOf(box)).toBe("rgb(255, 255, 255)");
  expect(await dialog()).toBe(around);
});

test("writing a note breaks none of the app's content security policy", async ({ page, app }) => {
  await page.addInitScript(() => {
    const seen: string[] = ((window as { violations?: string[] }).violations = []);
    document.addEventListener("securitypolicyviolation", (event) => seen.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  const box = await write(page, app);

  await paste(box, DELICATE);
  await paste(box, "# H\n\n| a |\n|---|\n| 1 |\n\n![x](https://example.com/x.png)\n\n<img src=https://example.com/y.png>");
  await insert(page, app);

  expect(await page.evaluate(() => (window as { violations?: string[] }).violations)).toEqual([]);
});

test("the note editor fills the dialog", async ({ page, app }) => {
  await openApp(page, app);
  await newNote(page);

  const width = async (part: Locator) => (await part.boundingBox())!.width;
  // All of the dialog's width, less the editor's own border. Asked again until
  // the dialog has finished growing into place.
  await expect
    .poll(async () => (await width(noteDialog(page).locator("header"))) - (await width(markdownBox(page))))
    .toBeLessThan(4);
});

test("a heading is written in the same font as the text", async ({ page, app }) => {
  await openApp(page, app);
  await newNote(page);
  await markdownBox(page).pressSequentially("# Title");
  await markdownBox(page).press("Enter");
  await markdownBox(page).pressSequentially("Text");

  const box = markdownBox(page);
  const font = (locator: typeof box) => locator.evaluate((element) => getComputedStyle(element).fontFamily);
  expect(await font(box.getByRole("heading", { name: "Title" }))).toBe(await font(box.getByRole("paragraph").first()));
});
