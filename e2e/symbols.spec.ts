// The generic outline symbols (Tabler) for the parts of a diagram that aren't a brand.
import { openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { openIcons, searchIcons } from "./icons";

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
