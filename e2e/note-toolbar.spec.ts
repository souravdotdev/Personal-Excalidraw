import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { insertWritten, linesOf, noteDialog, notes, paste, pictureOf, sourceOf, writeNote } from "./snippets";

const toolbar = (page: Page) => noteDialog(page).getByRole("toolbar", { name: "Formatting" });
const button = (page: Page, name: string) => toolbar(page).getByRole("button", { name, exact: true });
const press = (page: Page, name: string) => button(page, name).click();

test("the toolbar's headings and inline formats show in the saved Markdown and on the card", async ({ page, app }) => {
  const box = await writeNote(page, app);
  const type = (text: string) => page.keyboard.type(text);

  for (const level of [1, 2, 3]) {
    await press(page, `Heading ${level}`);
    await type(`Level ${level}`);
    await expect(box.getByRole("heading", { level, name: `Level ${level}` })).toBeVisible();
    await page.keyboard.press("Enter");
  }
  for (const [name, word] of [["Bold", "heavy"], ["Italic", "slanted"], ["Strikethrough", "gone"], ["Inline code", "a_b"]]) {
    await press(page, name);
    await type(word);
    await press(page, name);
    await type(" ");
  }
  // Pressed again, a heading is a paragraph once more.
  await page.keyboard.press("Enter");
  await press(page, "Heading 1");
  await type("plain");
  await press(page, "Heading 1");

  expect(await insertWritten(page, app)).toBe(
    ["# Level 1", "## Level 2", "### Level 3", "**heavy** *slanted* ~~gone~~ `a_b` ", "plain"].join("\n\n"),
  );
  const card = linesOf(await pictureOf(app, (await notes(app))[0].fileId)).join("\n");
  for (const words of ["Level 1", "Level 3", "heavy", "gone", "a_b", "plain"]) expect(card).toContain(words);
  expect(card).not.toMatch(/[#*~`]/);
});

test("the toolbar's lists, quote, code block and divider apply and come off again", async ({ page, app }) => {
  const box = await writeNote(page, app);
  const type = (text: string) => page.keyboard.type(text);
  const enter = () => page.keyboard.press("Enter");

  // Each is put on and taken off again, which must leave nothing behind.
  await type("start");
  for (const name of ["Bulleted list", "Numbered list", "Task list", "Quote", "Code block"]) {
    await press(page, name);
    await press(page, name);
  }
  await enter();
  // One kind of list turns into another.
  await press(page, "Bulleted list");
  await type("point");
  await press(page, "Numbered list");
  await expect(box.locator("ol")).toHaveText("point");
  await press(page, "Task list");
  await box.getByRole("checkbox").check();
  await press(page, "Numbered list");
  await enter();
  await enter();
  await press(page, "Bulleted list");
  await type("dot");
  await enter();
  await enter();
  await press(page, "Quote");
  await type("said");
  await enter();
  await enter();
  await press(page, "Code block");
  await type("a < b;");
  await page.keyboard.press("ControlOrMeta+Enter");
  await press(page, "Divider");
  await type("end");

  await expect(box.locator("blockquote")).toHaveText("said");
  await expect(box.locator("pre")).toHaveText("a < b;");
  await expect(box.getByRole("separator")).toBeVisible();
  expect(await insertWritten(page, app)).toBe(
    ["start", "1. point", "- dot", "> said", "```\na < b;\n```", "---", "end"].join("\n\n"),
  );
});

test("a divider put in an empty note leaves the cursor below it, pressed by mouse or keyboard", async ({ page, app }) => {
  const box = await writeNote(page, app);
  await press(page, "Divider");
  await page.keyboard.type("below");
  await expect(box.locator("hr + p")).toHaveText("below");

  await box.press("ControlOrMeta+a");
  await box.press("Backspace");
  await button(page, "Divider").press("Enter");
  await expect(box).toBeFocused();
  await page.keyboard.type("under");

  await expect(box.getByRole("separator")).toHaveCount(1);
  expect(await insertWritten(page, app)).toBe("---\n\nunder");
});

const TABLE_CONTROLS = ["Add row below", "Add column to the right", "Delete row", "Delete column", "Delete table"];

/** The text of each row of the table being written, its cells apart by "|". */
const rows = (page: Page) =>
  noteDialog(page)
    .getByRole("row")
    .evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.textContent).join("|")));

test("a table is inserted, and its rows and columns added and deleted", async ({ page, app }) => {
  const box = await writeNote(page, app);
  const type = (text: string) => page.keyboard.type(text);
  const tab = () => page.keyboard.press("Tab");
  for (const name of TABLE_CONTROLS) await expect(button(page, name)).toHaveCount(0);

  await type("Prices");
  await press(page, "Table");
  for (const name of TABLE_CONTROLS) await expect(button(page, name)).toBeVisible();
  // The cursor starts in the header row, which a Markdown table can't be without.
  await expect(button(page, "Delete row")).toBeDisabled();
  for (const cell of ["a", "b", "c"]) {
    await type(cell);
    await tab();
  }
  await type("1");
  await tab();
  await type("2");
  await tab();
  await type("3");
  expect(await rows(page)).toEqual(["a|b|c", "1|2|3", "||"]);

  await press(page, "Delete column");
  expect(await rows(page)).toEqual(["a|b", "1|2", "|"]);
  await box.getByRole("cell", { name: "2" }).click();
  await press(page, "Add column to the right");
  await box.getByRole("cell", { name: "1" }).click();
  await press(page, "Add row below");
  expect(await rows(page)).toEqual(["a|b|", "1|2|", "||", "||"]);
  // The row that goes is the one the cursor is in.
  await box.getByRole("cell", { name: "2" }).click();
  await press(page, "Delete row");
  expect(await rows(page)).toEqual(["a|b|", "||", "||"]);
  // A row added under the header is not a second header.
  await box.getByRole("columnheader", { name: "a" }).click();
  await press(page, "Add row below");
  await expect(box.getByRole("columnheader")).toHaveCount(3);
  await expect(box.getByRole("row")).toHaveCount(4);
  await box.getByRole("cell").first().click();
  await type("new");
  await box.getByRole("columnheader", { name: "a" }).click();
  await press(page, "Add column to the right");

  const source = await insertWritten(page, app);
  expect(source.split("\n").map((line) => line.replace(/ +/g, " ").replace(/-+/g, "-"))).toEqual([
    "Prices",
    "",
    "| a | | b | |",
    "| - | - | - | - |",
    "| new | | | |",
    "| | | | |",
    "| | | | |",
  ]);
  const card = linesOf(await pictureOf(app, (await notes(app))[0].fileId)).join("\n");
  expect(card).not.toContain("|");
});

test("a table can be taken out again, and a column keeps its alignment as the table is shaped", async ({ page, app }) => {
  const box = await writeNote(page, app);
  await paste(box, "| a | b |\n| :-: | --: |\n| 1 | 2 |");
  await box.getByRole("cell", { name: "1" }).click();
  await press(page, "Add row below");
  await press(page, "Add column to the right");
  await box.getByRole("cell", { name: "2" }).click();
  await press(page, "Delete column");
  await expect(box.getByRole("columnheader")).toHaveCount(2);

  await press(page, "Delete table");
  await expect(box.getByRole("table")).toHaveCount(0);
  await expect(button(page, "Delete table")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(box.getByRole("table")).toBeVisible();

  expect(await insertWritten(page, app)).toMatch(/^\| a +\|.*\n\| :-+: \| -+ \|/);
});

test("in a table, whose cells are each one line, the block formats are unavailable", async ({ page, app }) => {
  await writeNote(page, app);
  const blocks = ["Heading 1", "Bulleted list", "Numbered list", "Task list", "Quote", "Code block", "Table", "Divider"];
  await press(page, "Table");
  for (const name of blocks) await expect(button(page, name)).toBeDisabled();
  await expect(button(page, "Bold")).toBeEnabled();
});

test("a heading in a list and an empty quote come back as they were written", async ({ page, app }) => {
  const box = await writeNote(page, app);
  await press(page, "Bulleted list");
  await press(page, "Heading 2");
  await page.keyboard.type("Listed");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await press(page, "Quote");
  const source = await insertWritten(page, app);

  await page.getByRole("button", { name: "Edit snippet" }).click();
  await expect(box.getByRole("listitem").getByRole("heading", { level: 2, name: "Listed" })).toBeVisible();
  // The quote has a line to write in.
  await box.locator("blockquote p").click();
  await page.keyboard.type("said");
  await noteDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(noteDialog(page)).toBeHidden();
  expect(source).toContain("- ## Listed");
  await expect.poll(() => sourceOf(app)).toBe("- ## Listed\n\n> said");
});

/** The names of the buttons that show as applying where the cursor is. */
const pressed = (page: Page) =>
  toolbar(page)
    .getByRole("button", { pressed: true })
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));

test("the toolbar shows which formats apply where the cursor is", async ({ page, app }) => {
  const box = await writeNote(page, app);
  await paste(
    box,
    "## Head\n\n**bold** *slanted* ~~gone~~ `code`\n\n1. outer\n   - inner\n\n> - [ ] task\n\n```\nblock\n```\n\n| a |\n|---|\n| 1 |",
  );

  for (const [text, names] of [
    ["Head", ["Heading 2"]],
    ["bold", ["Bold"]],
    ["slanted", ["Italic"]],
    ["gone", ["Strikethrough"]],
    ["code", ["Inline code"]],
    ["outer", ["Numbered list"]],
    // The list it is in, not the one around that.
    ["inner", ["Bulleted list"]],
    ["task", ["Task list", "Quote"]],
    ["block", ["Code block"]],
    ["1", ["Table"]],
  ] as const) {
    await box.getByText(text, { exact: true }).click();
    await expect.poll(() => pressed(page), text).toEqual(names);
  }
  // Turned on for what is typed next.
  await box.getByText("outer").click();
  await page.keyboard.press("End");
  await press(page, "Bold");
  await expect(button(page, "Bold")).toHaveAttribute("aria-pressed", "true");
});

test("a button is unavailable where it would do nothing", async ({ page, app }) => {
  const box = await writeNote(page, app);
  await paste(box, "```\nblock\n```\n\n- [ ] task\n\n- ## listed\n\nplain");
  const unavailable = async (text: string, names: string[]) => {
    await box.getByText(text, { exact: true }).click();
    for (const name of names) await expect(button(page, name), `${name} in ${text}`).toBeDisabled();
  };

  await unavailable("block", ["Bold", "Italic", "Strikethrough", "Inline code"]);
  // A task starts with its words, and a task list holds no headings.
  await unavailable("task", ["Quote"]);
  await unavailable("listed", ["Task list"]);
  await box.getByText("plain").click();
  for (const each of await toolbar(page).getByRole("button").all()) await expect(each).toBeEnabled();
});

test("a heading, code block or task is turned into one another in one press", async ({ page, app }) => {
  const box = await writeNote(page, app);
  await paste(box, "## one\n\n```\ntwo\n```\n\n- [ ] three\n\n- [ ] four");

  await box.getByText("one").click();
  await press(page, "Task list");
  await box.getByText("two").click();
  await press(page, "Task list");
  await box.getByRole("paragraph").getByText("three").click();
  await press(page, "Heading 1");
  await box.getByRole("paragraph").getByText("four").click();
  await press(page, "Code block");

  expect(await insertWritten(page, app)).toBe("- [ ] one\n- [ ] two\n\n# three\n\n```\nfour\n```");
});

test("the toolbar is worked from the keyboard, without leaving the place in the text", async ({ page, app }) => {
  const box = await writeNote(page, app);
  const key = (name: string) => page.keyboard.press(name);
  await paste(box, "| a |\n|---|\n| 1 |\n| 2 |\n\nafter");

  // From the cell the cursor is in, where Shift+Tab would move to another.
  await box.getByRole("cell", { name: "1" }).click();
  await key("Alt+F10");
  await expect(button(page, "Bold")).toBeFocused();
  // Unavailable buttons are passed over, and the ends meet.
  await key("End");
  await expect(button(page, "Delete table")).toBeFocused();
  await key("ArrowRight");
  await expect(button(page, "Bold")).toBeFocused();
  await key("ArrowLeft");
  await key("ArrowLeft");
  await key("ArrowLeft");
  await expect(button(page, "Delete row")).toBeFocused();
  await key("Enter");
  await expect(box).toBeFocused();
  expect(await rows(page)).toEqual(["a", "2"]);

  // The toolbar is one stop for Tab, at the button last used.
  await box.getByText("after").click();
  await key("Shift+Tab");
  await expect(toolbar(page).locator(":focus")).toHaveCount(1);
  await key("Home");
  await expect(button(page, "Heading 1")).toBeFocused();
  await key("Space");
  await expect(box.getByRole("heading", { level: 1, name: "after" })).toBeVisible();
  await expect(box).toBeFocused();
  await key("Shift+Tab");
  await expect(button(page, "Heading 1")).toBeFocused();
  await key("Shift+Tab");
  await expect(noteDialog(page).getByRole("radio", { name: "Light" })).toBeFocused();
  await key("Tab");
  await key("Tab");
  await expect(box).toBeFocused();
});
