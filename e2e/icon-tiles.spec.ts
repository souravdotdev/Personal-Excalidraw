import type { Page } from "@playwright/test";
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
  await expectTile(page, "github (SVG Logos)", LIGHT);

  await switchTheme(page);
  await expectTile(page, "github (SVG Logos)", DARK);

  await switchTheme(page);
  await expectTile(page, "github (SVG Logos)", LIGHT);
});
