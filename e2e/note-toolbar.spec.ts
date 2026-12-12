import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { insertWritten, linesOf, noteDialog, notes, pictureOf, writeNote } from "./snippets";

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
