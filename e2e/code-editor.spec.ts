import type { Locator, Page } from "@playwright/test";
import { FROM_APP } from "./api";
import { openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";
import { codeBox, expectCode, newSnippet, paste, pictureOf, snippetDialog, snippets } from "./snippets";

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

async function insert(page: Page, app: App) {
  await snippetDialog(page).getByRole("button", { name: "Insert" }).click();
  await expect(snippetDialog(page)).toBeHidden();
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  return (await snippets(app))[0].customData.snippet.source as string;
}

test("what is typed is the code: nothing turns into formatting, and Tab indents", async ({ page, app }) => {
  await openApp(page, app);
  await newSnippet(page);
  const box = codeBox(page);
  await expect(box).toBeFocused();
  const type = (text: string) => page.keyboard.type(text);
  const press = (key: string) => page.keyboard.press(key);

  await type("``` ");
  await press("Enter");
  await type("# **not** bold  -- (c) -> ");
  await press("ControlOrMeta+b");
  await type("plain");
  await press("Enter");
  await press("Tab");
  await type("- one");
  // Blank lines don't leave the code, nor do the keys that would in a Note.
  for (const key of ["Enter", "Enter", "Enter", "Enter", "ArrowDown", "ArrowUp", "ArrowDown", "ControlOrMeta+Enter"]) {
    await press(key);
  }
  await type("> end");

  await expect(box.locator("pre")).toHaveCount(1);
  await expect(box.locator("h1, h2, ul, ol, strong, em, blockquote")).toHaveCount(0);
  const source = await insert(page, app);
  expect(source.startsWith("``` \n# **not** bold  -- (c) -> plain\n\t- one\n\n\n\n")).toBe(true);
  expect(source.endsWith("> end")).toBe(true);
});

/** Whitespace of every sort, and what would be formatting as Markdown or HTML. */
const PASTED = "\n  # Title\n\n\n\t- [ ] item   \n```js\n<b>x</b> &amp;  \n```\n    end\n";

test("pasted code keeps its whitespace and line breaks, and formatting that comes with it is left behind", async ({ page, app, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page, app);
  await newSnippet(page);
  const box = codeBox(page);
  /** Pastes what another editor would put on the clipboard. */
  const pasteBoth = async (text: string) => {
    await page.evaluate(async (text) => {
      const blob = (type: string, content: string) => new Blob([content], { type });
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": blob("text/plain", text),
          "text/html": blob("text/html", "<h1>Formatted</h1><ul><li>list</li></ul>"),
        }),
      ]);
    }, text);
    await page.keyboard.press("ControlOrMeta+v");
  };
  await expect(box).toBeFocused();

  await pasteBoth(PASTED.replaceAll("\n", "\r\n"));
  await expectCode(page, PASTED);
  // Over everything, and then into the middle.
  await box.press("ControlOrMeta+a");
  await pasteBoth("ab");
  await box.press("ArrowLeft");
  await pasteBoth("1\n  2");

  await expectCode(page, "a1\n  2b");
  expect(await insert(page, app)).toBe("a1\n  2b");
});

test("long lines scroll rather than wrap", async ({ page, app }) => {
  await openApp(page, app);
  await newSnippet(page);
  const box = codeBox(page);
  await paste(box, "a");
  const height = async () => (await box.locator("code").boundingBox())!.height;
  const oneLine = await height();

  await paste(box, "word ".repeat(80));

  expect(await height()).toBeCloseTo(oneLine, 0);
  const overflow = await box.evaluate((element) => {
    const scroller = element.parentElement!.parentElement!;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  expect(overflow).toBeGreaterThan(1000);
});

/** Puts a code snippet with exactly this source in the drawing, by way of the Snippets panel, and opens it. */
async function editKept(page: Page, app: App, source: string) {
  const response = await fetch(`${app.url}/api/snippets`, {
    method: "POST",
    headers: { ...FROM_APP, "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "code", name: "Kept", source, language: "python", theme: "dark" }),
  });
  expect(response.status).toBe(201);
  await openApp(page, app);
  await page.getByTitle("Snippets", { exact: true }).click();
  await page.getByRole("button", { name: "Insert Kept", exact: true }).click();
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await page.getByRole("button", { name: "Edit snippet" }).click();
  await expect(snippetDialog(page)).toBeVisible();
}

test("an existing snippet opens as it was, and applying it untouched keeps its source", async ({ page, app }) => {
  const source = "\n\tif x:  \r\n\t\treturn \"é λ\"\n\n";
  await editKept(page, app, source);
  const [{ fileId, width, height }] = await snippets(app);
  await expect(codeBox(page)).toBeFocused();
  await expect(codeBox(page)).toContainText("return");

  await snippetDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(snippetDialog(page)).toBeHidden();

  await expect.poll(async () => (await snippets(app))[0].customData.snippet.source).toBe(source);
  const [after] = await snippets(app);
  expect([after.fileId, after.width, after.height]).toEqual([fileId, width, height]);
});

test("Escape or Cancel while the picture is being drawn leaves the drawing alone", async ({ page, app }) => {
  await openApp(page, app);
  await newSnippet(page);
  await paste(codeBox(page), "late");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/snippets/code", async (route) => {
    await held;
    await route.continue();
  });
  const drawn = page.waitForResponse("**/api/snippets/code");

  await snippetDialog(page).getByRole("button", { name: "Insert" }).click();
  await page.keyboard.press("Escape");
  await expect(snippetDialog(page)).toBeHidden();
  release();
  await (await drawn).finished();

  await expect(saveStatus(page)).toHaveText("Saved");
  expect((await app.drawing())?.elements ?? []).toEqual([]);
});

test("too long code is reported when saved, and stays as it is", async ({ page, app }) => {
  await openApp(page, app);
  await newSnippet(page);
  const source = Array.from({ length: 1001 }, (_, i) => `x${i}`).join("\n");
  await paste(codeBox(page), source);
  await expect(snippetDialog(page).getByRole("alert")).toHaveCount(0);

  await snippetDialog(page).getByRole("button", { name: "Insert" }).click();

  await expect(snippetDialog(page).getByRole("alert")).toContainText("at most 1000 lines");
  await expectCode(page, source);
  // It goes once the code changes.
  await codeBox(page).press("ControlOrMeta+a");
  await page.keyboard.type("x");
  await expect(snippetDialog(page).getByRole("alert")).toHaveCount(0);
});

test("highlighting every language works offline and breaks none of the content security policy", async ({ page, app }) => {
  // The fixture fails a test whose page asks anything of the outside world, or that the policy has to stop.
  await openApp(page, app);
  await newSnippet(page);
  const box = codeBox(page);
  await paste(box, "function f() { return 'a' } # <b> SELECT 1\n+added\nkey: value");
  const languages = await snippetDialog(page).getByRole("combobox", { name: "Language" }).locator("option").allTextContents();

  for (const language of languages) {
    await choose(page, language);
    for (const theme of ["Light", "Dark"]) await snippetDialog(page).getByRole("radio", { name: theme }).check();
  }
  await choose(page, "Python");
  await expect.poll(async () => (await box.locator("span").count()) > 1).toBe(true);
});
