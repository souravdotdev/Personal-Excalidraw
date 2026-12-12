import { readFile } from "node:fs/promises";
import { FROM_APP } from "./api";
import { focusEditor, openApp, saveStatus } from "./editor";
import { expect, test } from "./fixtures";
import {
  canvasCentre,
  codeBox,
  dropPicture,
  editButton,
  images,
  insertSnippet,
  linesOf,
  newSnippet,
  pictureOf,
  screenMapping,
  snippetDialog,
  snippets,
} from "./snippets";

const centre = ({ x, y }: { x: number; y: number }) => [x, y] as const;

const PYTHON = ["def greet(name):", "    if name:", '        return f"Hello, {name}!"', "    return None"].join("\n");

test("a code snippet is inserted as a picture that keeps its source", async ({ page, app }) => {
  await openApp(page, app);

  await insertSnippet(page, { source: PYTHON, language: "Python" });

  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [snippet] = await snippets(app);
  expect(snippet.customData.snippet).toMatchObject({ kind: "code", source: PYTHON, language: "python", theme: "dark" });

  const svg = await pictureOf(app, snippet.fileId);
  // Its own monospace font travels with it.
  expect(svg).toContain("@font-face");
  expect(svg).toMatch(/url\(["']?data:font\/woff2;base64,/);
  // Indentation is kept exactly.
  expect(svg).toContain('xml:space="preserve"');
  expect(linesOf(svg)).toEqual(PYTHON.split("\n"));
  // Nothing in it points outside the file.
  expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
});

test("one undo takes an inserted snippet out again, and a reload keeps it", async ({ page, app }) => {
  await openApp(page, app);
  await insertSnippet(page, { source: "SELECT 1;", language: "SQL" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await snippets(app)).length).toBe(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");

  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [snippet] = await snippets(app);
  expect(snippet.customData.snippet.source).toBe("SELECT 1;");
  // Still recognised as a snippet after the reload.
  await page.mouse.click(...centre(await canvasCentre(page)));
  await expect(editButton(page)).toBeVisible();
});

test("the Edit button changes a snippet in place, as one undo step", async ({ page, app }) => {
  await openApp(page, app);
  await insertSnippet(page, { source: "let a = 1;", language: "JavaScript" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  const [before] = await snippets(app);

  // The new snippet is selected, so its Edit button is showing.
  await editButton(page).click();
  await expect(snippetDialog(page)).toHaveAccessibleName("Edit code snippet");
  await expect(codeBox(page)).toHaveValue("let a = 1;");
  await expect(snippetDialog(page).getByRole("combobox", { name: "Language" })).toHaveValue("javascript");
  await codeBox(page).fill("let a = 1;\nlet b = 2;\nlet c = a + b;");
  await snippetDialog(page).getByRole("radio", { name: "Light" }).check();
  // The preview follows what is typed.
  await expect(snippetDialog(page).getByRole("img", { name: "Preview" })).toBeVisible();
  await snippetDialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(snippetDialog(page)).toBeHidden();

  await expect.poll(async () => (await snippets(app))[0]?.customData.snippet.source).toBe("let a = 1;\nlet b = 2;\nlet c = a + b;");
  const [after] = await snippets(app);
  expect(await snippets(app)).toHaveLength(1);
  expect(after.id).toBe(before.id);
  expect(after.customData.snippet.theme).toBe("light");
  expect(after.fileId).not.toBe(before.fileId);
  // Same place, same width scale; taller for the extra lines.
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
  expect(after.height).toBeGreaterThan(before.height);
  expect(linesOf(await pictureOf(app, after.fileId))).toEqual(["let a = 1;", "let b = 2;", "let c = a + b;"]);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await snippets(app))[0]?.customData.snippet.source).toBe("let a = 1;");
  expect((await snippets(app))[0].fileId).toBe(before.fileId);
});

test("a snippet the user resized keeps its scale when edited", async ({ page, app }) => {
  await openApp(page, app);
  await insertSnippet(page, { source: "x = 1", language: "Python" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  const [inserted] = await snippets(app);

  // Drag the bottom-right corner out, keeping the proportions.
  const { x, y } = await canvasCentre(page);
  await page.mouse.move(x + inserted.width / 2 + 1, y + inserted.height / 2 + 1);
  await page.mouse.down();
  await page.mouse.move(x + inserted.width + 1, y + inserted.height + 1, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await snippets(app))[0].width).toBeGreaterThan(inserted.width * 1.3);
  const [resized] = await snippets(app);
  const scale = resized.width / inserted.width;

  await editButton(page).click();
  await codeBox(page).fill("x = 1\ny = 2");
  await snippetDialog(page).getByRole("button", { name: "Apply" }).click();

  await expect.poll(async () => (await snippets(app))[0].customData.snippet.source).toBe("x = 1\ny = 2");
  const [edited] = await snippets(app);
  expect(edited.width / edited.customData.snippet.width).toBeCloseTo(scale, 2);
  expect(edited.height / edited.customData.snippet.height).toBeCloseTo(scale, 2);
  expect(edited.x).toBeCloseTo(resized.x);
  expect(edited.y).toBeCloseTo(resized.y);
});

test("double-clicking a snippet opens it for editing, while an ordinary picture still crops", async ({ page, app }) => {
  await openApp(page, app);
  await insertSnippet(page, { source: "fn main() {}", language: "Rust" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  const [snippet] = await snippets(app);
  const toScreen = await screenMapping(page, snippet);
  await focusEditor(page);
  await expect(editButton(page)).toBeHidden();

  await page.mouse.dblclick(...toScreen(snippet.x + snippet.width / 2, snippet.y + snippet.height / 2));

  await expect(snippetDialog(page)).toHaveAccessibleName("Edit code snippet");
  await expect(codeBox(page)).toHaveValue("fn main() {}");
  await page.keyboard.press("Escape");
  await expect(snippetDialog(page)).toBeHidden();
  expect((await snippets(app))[0].fileId).toBe(snippet.fileId);

  await dropPicture(page, ...toScreen(snippet.x + snippet.width / 2, snippet.y + snippet.height + 160));
  await expect.poll(async () => (await images(app)).length).toBe(2);
  const picture = (await images(app)).find((image) => !image.customData?.snippet);
  const pictureCentre = toScreen(picture.x + picture.width / 2, picture.y + picture.height / 2);
  await page.mouse.click(...pictureCentre);
  await expect(editButton(page)).toBeHidden();
  await page.mouse.dblclick(...pictureCentre);

  await expect(page.getByText("to finish cropping")).toBeVisible();
  await expect(snippetDialog(page)).toBeHidden();
});

test("typing in the dialog leaves the drawing alone, and Escape changes nothing", async ({ page, app }) => {
  await openApp(page, app);
  await insertSnippet(page, { source: "a", language: "Plain text" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);

  // The snippet is still selected, and these keys would delete it.
  await editButton(page).click();
  await codeBox(page).press("End");
  await codeBox(page).press("Backspace");
  await codeBox(page).press("Delete");
  await codeBox(page).pressSequentially("bc");
  await expect(codeBox(page)).toHaveValue("bc");
  await page.keyboard.press("Escape");

  await expect(snippetDialog(page)).toBeHidden();
  await expect(saveStatus(page)).toHaveText("Saved");
  expect((await snippets(app)).map((e) => e.customData.snippet.source)).toEqual(["a"]);
});

test("a copied, pasted or duplicated snippet can still be edited", async ({ page, app, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page, app);
  await insertSnippet(page, { source: "echo hi", language: "Bash" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);

  await page.keyboard.press("ControlOrMeta+d");
  await expect.poll(async () => (await snippets(app)).length).toBe(2);
  await page.keyboard.press("ControlOrMeta+c");
  await page.mouse.move(400, 650);
  await page.keyboard.press("ControlOrMeta+v");
  await expect.poll(async () => (await snippets(app)).length).toBe(3);

  const all = await snippets(app);
  expect(new Set(all.map((e) => e.id)).size).toBe(3);
  for (const element of all) expect(element.customData.snippet).toMatchObject({ source: "echo hi", language: "bash" });
  // The pasted copy is selected, and opens for editing.
  await editButton(page).click();
  await expect(codeBox(page)).toHaveValue("echo hi");
});

test("a snippet goes into an exported SVG with its font", async ({ page, app }) => {
  // Without the native save dialog, which a test can't operate, the editor downloads the file.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await openApp(page, app);
  await insertSnippet(page, { source: "const answer = 42;", language: "TypeScript" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [snippet] = await snippets(app);

  await page.keyboard.press("ControlOrMeta+Shift+e");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to SVG" }).click();

  const exported = await readFile(await (await download).path(), "utf8");
  expect(exported).toContain((await app.drawing())!.files[snippet.fileId].dataURL);
});

test("dark is the default, light is a light card, and code is highlighted", async ({ page, app }) => {
  await openApp(page, app);
  await insertSnippet(page, { source: PYTHON, language: "Python" });
  await insertSnippet(page, { source: PYTHON, language: "Python", theme: "Light" });
  await expect.poll(async () => (await snippets(app)).length).toBe(2);

  const [dark, light] = await snippets(app);
  expect(light.customData.snippet.theme).toBe("light");
  const brightness = (svg: string) => {
    const [, hex] = svg.match(/<rect [^>]*fill="#([0-9a-f]{6})"/i)!;
    return [0, 2, 4].reduce((sum, at) => sum + parseInt(hex.slice(at, at + 2), 16), 0) / 3;
  };
  const darkSvg = await pictureOf(app, dark.fileId);
  expect(brightness(darkSvg)).toBeLessThan(60);
  expect(brightness(await pictureOf(app, light.fileId))).toBeGreaterThan(200);
  // Keywords, names and strings each have their own colour.
  expect(new Set([...darkSvg.matchAll(/<tspan fill="([^"]+)"/g)].map(([, fill]) => fill)).size).toBeGreaterThanOrEqual(3);
});

test("a long line is wrapped, many lines fit, and a snippet that is far too long is refused", async ({ page, app }) => {
  await openApp(page, app);
  const longLine = `const words = [${Array.from({ length: 40 }, (_, i) => `"w${i}"`).join(", ")}];`;
  const many = Array.from({ length: 600 }, (_, i) => `line ${i + 1}`).join("\n");

  await insertSnippet(page, { source: longLine, language: "JavaScript" });
  await insertSnippet(page, { source: many, language: "Plain text" });
  await expect.poll(async () => (await snippets(app)).length).toBe(2);

  const [wrapped, tall] = await snippets(app);
  const lines = linesOf(await pictureOf(app, wrapped.fileId));
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.join("")).toBe(longLine);
  expect(wrapped.customData.snippet.width).toBeLessThan(1200);
  expect(linesOf(await pictureOf(app, tall.fileId))).toHaveLength(600);

  await newSnippet(page);
  await codeBox(page).fill(Array.from({ length: 1001 }, () => "x").join("\n"));
  await expect(snippetDialog(page).getByRole("alert")).toContainText("at most 1000 lines");
  await snippetDialog(page).getByRole("button", { name: "Insert" }).click();
  await expect(snippetDialog(page)).toBeVisible();
  await snippetDialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(await snippets(app)).toHaveLength(2);
});

test("only the app itself may have a snippet drawn", async ({ app }) => {
  const body = JSON.stringify({ source: "x", language: "python", theme: "dark" });
  const headers = { "Content-Type": "application/json" };

  expect((await fetch(`${app.url}/api/snippets/code`, { method: "POST", headers, body })).status).toBe(403);
  const unknown = await fetch(`${app.url}/api/snippets/code`, {
    method: "POST",
    headers: { ...headers, ...FROM_APP },
    body: JSON.stringify({ source: "x", language: "klingon", theme: "dark" }),
  });
  expect(unknown.status).toBe(400);
});

test("a view-only tab offers no way to add a snippet", async ({ page, app }) => {
  await openApp(page, app);
  const second = await page.context().newPage();
  await openApp(second, app);
  await expect(page.getByText("this one is view-only")).toBeVisible();

  await page.getByTestId("main-menu-trigger").click();
  await expect(page.getByRole("button", { name: "Export image..." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Code snippet" })).toHaveCount(0);
});
