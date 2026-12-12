import type { Locator, Page } from "@playwright/test";
import { openApp } from "./editor";
import { expect, test } from "./fixtures";
import { codeBox, newSnippet, paste, pictureOf, snippetDialog, snippets } from "./snippets";

/** The colour a piece of code is shown in where it is written, as "#rrggbb". */
const colourOf = (box: Locator, piece: string) =>
  box.getByText(piece, { exact: true }).evaluate((element) => {
    const [r, g, b] = getComputedStyle(element).color.match(/\d+/g)!.map(Number);
    return `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
  });

/** The colour a piece of code has in a snippet's picture. */
const colourIn = (svg: string, piece: string) =>
  svg.match(new RegExp(`<tspan fill="([^"]+)">\\s*${piece}\\s*</tspan>`))?.[1].toLowerCase();

const choose = (page: Page, language: string) =>
  snippetDialog(page).getByRole("combobox", { name: "Language" }).selectOption({ label: language });

test("code is highlighted as it is typed, in the colours of its picture", async ({ page, app }) => {
  await openApp(page, app);
  await newSnippet(page);
  const box = codeBox(page);
  await expect(box).toBeFocused();

  await page.keyboard.type('const word = "hi";');

  await expect.poll(() => colourOf(box, "const")).not.toBe(await colourOf(box, "word"));
  const shown = [await colourOf(box, "const"), await colourOf(box, '"hi"')];
  await snippetDialog(page).getByRole("button", { name: "Insert" }).click();
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  const svg = await pictureOf(app, (await snippets(app))[0].fileId);
  expect(shown).toEqual([colourIn(svg, "const"), colourIn(svg, '"hi"')]);
});

test("the highlighting and the writing surface follow the language and the theme", async ({ page, app }) => {
  await openApp(page, app);
  await newSnippet(page);
  const box = codeBox(page);
  await paste(box, "def greet():\n    pass");
  const surface = () => box.evaluate((element) => getComputedStyle(element.parentElement!.parentElement!).backgroundColor);
  await choose(page, "Plain text");
  await expect.poll(surface).toBe("rgb(13, 17, 23)");
  // Nothing is picked out in plain text, so the code is one piece.
  await expect(box.locator("span")).toHaveCount(2);
  const plain = await colourOf(box, "def greet():");

  await choose(page, "Python");
  await expect.poll(() => colourOf(box, "def")).not.toBe(plain);
  const dark = await colourOf(box, "def");

  await snippetDialog(page).getByRole("radio", { name: "Light" }).check();
  await expect.poll(surface).toBe("rgb(255, 255, 255)");
  expect(await colourOf(box, "def")).not.toBe(dark);
  // The code editor is the preview.
  await expect(snippetDialog(page).getByRole("img", { name: "Preview" })).toHaveCount(0);
});
