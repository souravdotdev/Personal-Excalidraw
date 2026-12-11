import type { Page } from "@playwright/test";
import { drawRectangle, openApp } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";

const externalLinks = (page: Page) => page.locator('a[href^="http"]').filter({ visible: true });

test("the menu has no social links, sharing or collaboration", async ({ page, app }) => {
  await openApp(page, app);

  await page.getByTestId("main-menu-trigger").click();

  const menu = page.getByTestId("dropdown-menu");
  await expect(menu.getByText("Export image...")).toBeVisible();
  await expect(menu.getByText("Help")).toBeVisible();
  await expect(menu.getByText("Reset the canvas")).toBeVisible();
  await expect(menu.getByText(/github|discord|follow us|collaboration|excalidraw\+|sign up/i)).toHaveCount(0);
  await expect(externalLinks(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /share|collaboration/i })).toHaveCount(0);
});

test("saving to a file offers no shareable link", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page);

  await page.getByTestId("main-menu-trigger").click();
  await page.getByTestId("json-export-button").click();

  await expect(page.getByRole("button", { name: "Save to file" })).toBeVisible();
  await expect(page.getByText(/shareable link|export to link|excalidraw\+/i)).toHaveCount(0);
});

test("help shows the shortcuts without links to the outside", async ({ page, app }) => {
  await openApp(page, app);

  await page.keyboard.press("Shift+?");

  await expect(page.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible();
  await expect(externalLinks(page)).toHaveCount(0);
});

test("there are no AI tools and no web embeds", async ({ page, app }) => {
  await openApp(page, app);

  await page.getByTitle("More tools").click();

  const tools = page.locator(".App-toolbar__extra-tools-dropdown");
  await expect(tools.getByText("Frame tool")).toBeVisible();
  await expect(tools.getByText("Laser pointer")).toBeVisible();
  await expect(tools.getByText("Mermaid to Excalidraw")).toBeVisible();
  await expect(tools.getByText("Web Embed")).toBeHidden();
  await expect(tools.getByText(/\bAI\b|text to diagram|wireframe to code/i)).toHaveCount(0);
});

test("converting a Mermaid diagram works without links to the outside", async ({ page, app }) => {
  await openApp(page, app);

  await page.getByTitle("More tools").click();
  await page.getByText("Mermaid to Excalidraw").click();
  await expect(page.getByText("Mermaid Syntax")).toBeVisible();
  await expect(page.getByRole("link", { name: "Flowchart" })).toBeHidden();
  await expect(externalLinks(page)).toHaveCount(0);
  // Insert does nothing until the preview is ready.
  await expect(page.locator(".ttd-dialog-output-canvas-container canvas")).toBeVisible();
  await page.getByRole("button", { name: "Insert" }).click();

  await expect.poll(async () => (await app.drawing())?.elements.length ?? 0).toBeGreaterThan(1);
});

test("the library works without a way to browse or publish online", async ({ page, app }) => {
  await openApp(page, app);
  await drawRectangle(page, 600, 300, 160, 100);
  // On its right edge, clear of the panel of shape settings.
  await page.mouse.click(760, 350, { button: "right" });
  await page.getByText("Add to library").click();

  await page.getByRole("checkbox", { name: "Library" }).check({ force: true });
  const library = page.locator(".layer-ui__library");
  await expect(library).toBeVisible();
  await expect(library.getByText("Browse libraries")).toBeHidden();
  await expect(externalLinks(page)).toHaveCount(0);

  // Selecting an item is what would offer to publish it.
  const item = library.locator(".library-unit__active:not(:has(.library-unit__adder))");
  await item.locator(".library-unit__dragger").click({ modifiers: ["Shift"] });
  await library.getByTestId("dropdown-menu-button").click();
  const menu = page.getByTestId("dropdown-menu");
  await expect(menu.getByText("Remove")).toBeVisible();
  await expect(page.getByTestId("lib-dropdown--export")).toBeVisible();
  await expect(menu.getByText(/publish/i)).toBeHidden();
});

test("a web embed in a drawing loads nothing", async ({ page, app }) => {
  const embed = {
    id: "embed",
    type: "embeddable",
    x: 300,
    y: 200,
    width: 560,
    height: 315,
    link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  };
  await app.write(DEFAULT_DRAWING, JSON.stringify({ type: "excalidraw", version: 2, elements: [embed], appState: {}, files: {} }));

  await openApp(page, app);
  // Clicking in the middle is what activates an embed.
  await page.mouse.click(580, 357);
  await page.mouse.click(580, 357);

  await expect(page.locator("iframe")).toHaveCount(0);
});
