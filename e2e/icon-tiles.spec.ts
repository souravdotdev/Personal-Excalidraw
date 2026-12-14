import type { Locator, Page } from "@playwright/test";
import { openApp } from "./editor";
import { expect, test } from "./fixtures";
import { insertButton, openIcons, searchBox } from "./icons";

/**
 * The editor's own shortcut for switching between light and dark. It only hears
 * it with focus inside the editor, and in the search box it would be typing.
 */
const switchTheme = (page: Page) =>
  page.getByRole("group", { name: "Icon category" }).getByRole("button", { name: "All" }).press("Alt+Shift+D");

const LIGHT = { tile: "rgb(255, 255, 255)", picture: "none" };
// What the editor does to its canvas in the dark theme, and what that makes of white.
const DARK = { tile: "rgb(18, 18, 18)", picture: "invert(0.93) hue-rotate(180deg)" };

async function expectTile(page: Page, name: string, look: typeof LIGHT) {
  const tile = insertButton(page, name);
  await expect(tile).toHaveCSS("background-color", look.tile);
  await expect(tile.locator("img")).toHaveCSS("filter", look.picture);
}

test("tiles follow the editor's theme, showing each icon as the canvas draws it", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("github");
  await expectTile(page, "github (SVG Logos)", DARK);

  await switchTheme(page);
  await expectTile(page, "github (SVG Logos)", LIGHT);

  await switchTheme(page);
  await expectTile(page, "github (SVG Logos)", DARK);
});

/** WCAG contrast of the element's text against the background of its tile. */
const licenceContrast = (tile: Locator) =>
  tile.evaluate((element) => {
    const luminance = (colour: string) => {
      const [r, g, b] = colour.match(/[\d.]+/g)!.map((v) => {
        const c = Number(v) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const text = luminance(getComputedStyle(element.querySelector("span")!).color);
    const back = luminance(getComputedStyle(element).backgroundColor);
    return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
  });

test("shape thumbnails and Iconify results get the same tiles, with a readable licence", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  const shape = "load balancer (System design)";
  const fetched = "narwhal (Material Design Icons, from Iconify, Apache 2.0)";

  for (const look of [DARK, LIGHT]) {
    if (look === LIGHT) await switchTheme(page);
    await searchBox(page).fill("load balancer");
    await expectTile(page, shape, look);
    await searchBox(page).fill("narwhal");
    await expectTile(page, fetched, look);
    // The least that WCAG asks of small text.
    expect(await licenceContrast(insertButton(page, fetched))).toBeGreaterThanOrEqual(4.5);
  }
});

test("the tile about to be inserted is marked, by pointer and by keyboard, in both themes", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("github");
  const tile = insertButton(page, "github (SVG Logos)");
  const border = () => tile.evaluate((element) => getComputedStyle(element).borderTopColor);

  for (const look of [DARK, LIGHT]) {
    if (look === LIGHT) await switchTheme(page);
    await expect(tile).toHaveCSS("background-color", look.tile);
    await searchBox(page).hover();
    await searchBox(page).focus();
    const resting = await border();

    await tile.hover();
    await expect.poll(border).not.toBe(resting);

    await searchBox(page).hover();
    await expect.poll(border).toBe(resting);
    // Away and back with Tab, so that it counts as keyboard focus.
    await tile.focus();
    await page.keyboard.press("Shift+Tab");
    await expect.poll(border).toBe(resting);
    await page.keyboard.press("Tab");
    await expect(tile).toBeFocused();
    await expect.poll(border).not.toBe(resting);
  }
});
