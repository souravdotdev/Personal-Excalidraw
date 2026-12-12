// The generic outline symbols (Tabler) for the parts of a diagram that aren't a brand.
import type { Page } from "@playwright/test";
import { openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { insertButton, openIcons, searchBox, searchIcons } from "./icons";

/** Everything in a category, a page at a time. */
async function browseAll(app: App, category: string) {
  const all = [];
  for (let offset = 0, total = 1; offset < total; offset += 200) {
    const page = await searchIcons(app, { category, offset, limit: 200 });
    total = page.total;
    all.push(...page.icons);
  }
  return all;
}

test("the Symbols category holds outline symbols only, with no filled variants or brand logos", async ({ app }) => {
  const symbols = await browseAll(app, "symbols");

  expect(symbols.length).toBeGreaterThan(4000);
  expect(symbols.every((icon) => icon.id.startsWith("tabler:") && icon.set === "Tabler")).toBe(true);
  expect(symbols.filter((icon) => /[:-]filled(-|$)/.test(icon.id))).toEqual([]);
  expect(symbols.filter((icon) => icon.id.startsWith("tabler:brand-"))).toEqual([]);
  // Nor can one be had by asking for it by id.
  for (const id of ["tabler:user-filled", "tabler:brand-github"]) {
    const response = await fetch(`${app.url}/api/icons/svg?id=${id}`);
    expect(response.status, id).toBe(404);
  }
});

test("Symbols can be browsed in the panel", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  const categories = page.getByRole("group", { name: "Icon category" });
  const results = page.getByRole("button", { name: /^Insert / });

  await categories.getByRole("button", { name: "Symbols" }).click();

  await expect(results.first()).toHaveAccessibleName(/\(Tabler\)$/);
  await expect(results).toHaveCount(60);
  await expect(results.filter({ hasNot: page.locator('img[src*="tabler"]') })).toHaveCount(0);
});

const ids = (result: { icons: { id: string }[] }) => result.icons.map((icon) => icon.id);

test("searching for a part that isn't a brand finds a symbol", async ({ app }) => {
  for (const q of ["API", "webhook", "function"]) {
    expect.soft(ids(await searchIcons(app, { q })), `searching "${q}"`).toContain(`tabler:${q.toLowerCase()}`);
  }
});

test("a brand logo or a hand-drawn shape comes before a symbol that matches as well", async ({ app }) => {
  for (const [q, shape] of [
    ["server", "system-design:server"],
    ["database", "system-design:relational-database"],
  ]) {
    const found = ids(await searchIcons(app, { q }));
    expect.soft(found[0], `searching "${q}"`).toBe(shape);
    expect.soft(found, `searching "${q}"`).toContain(`tabler:${q}`);
  }
  // Both sets have one called exactly this.
  const found = ids(await searchIcons(app, { q: "snowflake" }));
  expect(found.slice(0, 2)).toEqual(["logos:snowflake-icon", "logos:snowflake"]);
  expect(found.indexOf("simple-icons:snowflake")).toBeLessThan(found.indexOf("tabler:snowflake"));
});

const live = async (app: App) => ((await app.drawing())?.elements ?? []).filter((e) => !e.isDeleted);

test("an inserted symbol has its whole name written under it, grouped with it", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("file text");

  await insertButton(page, "file text (Tabler)").click();

  await expect.poll(async () => (await live(app)).length).toBe(2);
  const elements = await live(app);
  const image = elements.find((e) => e.type === "image");
  const label = elements.find((e) => e.type === "text");
  // "text" says what the symbol is of; in a logo's name it would only say which version.
  expect(label.text).toBe("File Text");
  expect(label.y).toBeGreaterThan(image.y + image.height);
  expect(image.groupIds).toHaveLength(1);
  expect(label.groupIds).toEqual(image.groupIds);
});

/**
 * Where the screen differs clearly from the empty canvas, within `area`: how
 * many pixels do, and the top of the highest one.
 */
async function ink(page: Page, area: { x: number; y: number; width: number; height: number }) {
  const png = (await page.screenshot({ clip: area })).toString("base64");
  const found = await page.evaluate(async (png) => {
    // Not fetched as a data: URL, which the app's content policy refuses.
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    canvas.drawImage(bitmap, 0, 0);
    const { data, width } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
    const light = (i: number) => (data[i] + data[i + 1] + data[i + 2]) / 3;
    let pixels = 0;
    let top = -1;
    // The corner is bare canvas.
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(light(i) - light(0)) < 128) continue;
      if (top < 0) top = Math.floor(i / 4 / width);
      pixels++;
    }
    return { pixels, top, background: light(0) };
  }, png);
  return { ...found, top: area.y + found.top };
}

test("an inserted symbol can be seen on a light and on a dark canvas", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("webhook");
  await insertButton(page, "webhook (Tabler)").click();
  await expect.poll(async () => (await live(app)).length).toBe(2);
  // Deselected, so that only the drawing itself is left in the middle of the screen.
  await page.mouse.click(600, 700);
  await expect(page.getByText("Stroke", { exact: true })).toBeHidden();
  // Clear of the sidebars and the toolbar.
  const middle = { x: 500, y: 150, width: 450, height: 500 };
  const onLight = await ink(page, middle);
  // The top of what was added is the symbol; its name is further down.
  const symbol = { ...middle, y: onLight.top - 4, height: 70 };

  for (const theme of ["light", "dark"]) {
    if (theme === "dark") await page.keyboard.press("Shift+Alt+D");
    await expect.poll(async () => (await ink(page, symbol)).pixels, { message: theme }).toBeGreaterThan(150);
    const { background } = await ink(page, symbol);
    expect(background > 128, `${theme} canvas`).toBe(theme === "light");
  }
});

test("shorthand for a concept finds a symbol that fits it", async ({ app }) => {
  // What someone types, and the symbol they expect near the top.
  const expected = {
    llm: "tabler:brain",
    genai: "tabler:sparkles",
    fn: "tabler:function",
    db: "tabler:database",
  };
  for (const [shorthand, id] of Object.entries(expected)) {
    const found = ids(await searchIcons(app, { q: shorthand, limit: 10 }));
    expect.soft(found, `searching "${shorthand}"`).toContain(id);
  }
});
