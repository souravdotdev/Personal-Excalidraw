// Before anything is typed, the hand-written list of common tech leads.
import { readFileSync } from "node:fs";
import type { IconifyJSON } from "@iconify/types";
import { COMMON_ICONS } from "../src/server/common-icons";
import { openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { openIcons, searchIcons } from "./icons";

const ids = (result: { icons: { id: string }[] }) => result.icons.map((icon) => icon.id);

/** The AWS and Azure sets are downloaded while building, so may be missing. */
const isOptional = (id: string) => /^(aws|azure):/.test(id);

/** The listed ids, in list order, leaving out optional ones that weren't found. */
const present = (listed: string[], found: string[]) => listed.filter((id) => !isOptional(id) || found.includes(id));

/** A set's ids as the set itself lists them, which is the order they are browsed in. */
function setIds(prefix: string): string[] {
  const file = new URL(import.meta.resolve(`@iconify-json/${prefix}/icons.json`));
  const { icons }: IconifyJSON = JSON.parse(readFileSync(file, "utf8"));
  return Object.entries(icons).flatMap(([name, { hidden }]) => (hidden ? [] : [`${prefix}:${name}`]));
}

/** Everything in a category, a page at a time. */
async function browseAll(app: App, category: string) {
  const all: string[] = [];
  for (let offset = 0, total = 1; offset < total; offset += 200) {
    const page = await searchIcons(app, { category, offset, limit: 200 });
    total = page.total;
    all.push(...ids(page));
  }
  return all;
}

test("All opens on the common icons, in list order", async ({ app }) => {
  const found = ids(await searchIcons(app, { limit: 200 }));

  expect(found.slice(0, 3)).toEqual(["logos:javascript", "logos:typescript-icon", "logos:python"]);
  const common = present(COMMON_ICONS, found);
  expect(found.slice(0, common.length)).toEqual(common);
});

for (const [category, label, sets] of [
  ["tech", "Tech logos", /^(logos|devicon|simple-icons):/],
  ["symbols", "Symbols", /^tabler:/],
] as const) {
  test(`${label} leads with its own common icons`, async ({ app }) => {
    const own = COMMON_ICONS.filter((id) => sets.test(id));
    expect(own.length).toBeGreaterThan(20);

    const found = ids(await searchIcons(app, { category, limit: 200 }));

    expect(found.slice(0, own.length)).toEqual(own);
  });
}

test("everything else follows in its usual order, and pages never repeat or skip an icon", async ({ app }) => {
  const usual = ["logos", "devicon", "simple-icons"].flatMap(setIds);
  const own = COMMON_ICONS.filter((id) => usual.includes(id));

  expect(await browseAll(app, "tech")).toEqual([...own, ...usual.filter((id) => !own.includes(id))]);

  const all = await browseAll(app, "");
  expect(new Set(all).size).toBe(all.length);
});

test("other categories and typed searches are ordered as before", async ({ app }) => {
  // Some of Google Cloud's are on the list, but only All leads with them.
  expect(COMMON_ICONS).toContain("gcp:cloud-run");
  expect(await browseAll(app, "gcp")).toEqual(setIds("gcp"));
  const [shape] = ids(await searchIcons(app, { category: "system-design" }));
  expect(shape).toBe("system-design:server");

  // JavaScript heads the list, and still comes after what was typed exactly.
  const found = ids(await searchIcons(app, { q: "java" }));
  expect(found.slice(0, 2)).toEqual(["logos:java", "devicon:java"]);
});

test("the Icons panel opens on the common icons, and Show more carries on from there", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  const results = page.getByRole("button", { name: /^Insert / });
  const shown = () => results.evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute("aria-label")));

  await expect(results).toHaveCount(60);
  await expect(results.first()).toHaveAccessibleName("Insert javascript (SVG Logos)");
  await page.getByRole("button", { name: "Show more" }).click();
  await page.getByRole("button", { name: "Show more" }).click();

  // Past the end of the list, so the rest has started.
  await expect(results).toHaveCount(180);
  expect(new Set(await shown()).size).toBe(180);
});
