import type { Page } from "@playwright/test";
import { openApp, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";
import { insertNote, insertSnippet, screenMapping, snippets } from "./snippets";

/**
 * How bright the screen is just inside a card's corner, or `outside` it on the
 * bare canvas, from 0 (black) to 255.
 */
async function brightness(page: Page, app: App, { outside = false } = {}) {
  const [card] = await snippets(app);
  const toScreen = await screenMapping(page, card);
  const [x, y] = toScreen(outside ? card.x - 30 : card.x + 8, card.y + 14);
  const shot = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(image, 0, 0);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return (r + g + b) / 3;
  }, shot);
}

async function expectColour(page: Page, app: App, theme: "Dark" | "Light") {
  const poll = expect.poll(() => brightness(page, app));
  await (theme === "Dark" ? poll.toBeLessThan(80) : poll.toBeGreaterThan(200));
}

const toggleCanvasTheme = (page: Page) => page.keyboard.press("Alt+Shift+D");

for (const kind of ["note", "code"] as const) {
  for (const theme of ["Dark", "Light"] as const) {
    test(`a ${theme.toLowerCase()} ${kind} card is ${theme.toLowerCase()} on a dark canvas and on a light one`, async ({ page, app }) => {
      await openApp(page, app);
      const insert = kind === "note" ? insertNote : insertSnippet;
      await insert(page, { source: "x", theme });
      await expect.poll(async () => (await snippets(app)).length).toBe(1);
      await expect(page.locator(".excalidraw.theme--dark")).toBeVisible();
      await expectColour(page, app, theme);
      // A dark card sits on the dark canvas as the same colour.
      if (theme === "Dark") expect(await brightness(page, app)).toBe(await brightness(page, app, { outside: true }));

      await toggleCanvasTheme(page);
      await expect(page.locator(".excalidraw.theme--dark")).toHaveCount(0);
      await expectColour(page, app, theme);
    });
  }
}

test("a card saved before this fix shows its own colours on a dark canvas, and opening it rewrites nothing", async ({ page, app }) => {
  await openApp(page, app);
  await insertNote(page, { source: "x", theme: "Dark" });
  await expect.poll(async () => (await snippets(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  // As the app used to save it: named for what it is.
  const drawing = (await app.drawing())!;
  const [{ fileId }] = await snippets(app);
  drawing.files[fileId].mimeType = "image/svg+xml";
  const [header, data] = drawing.files[fileId].dataURL.split(",");
  const svg = Buffer.from(data, "base64").toString("utf8").replace('rx="12" fill="#000000"/>', 'rx="12" fill="#232329"/>');
  drawing.files[fileId].dataURL = `${header},${Buffer.from(svg).toString("base64")}`;
  await page.goto("about:blank");
  await app.write(DEFAULT_DRAWING, JSON.stringify(drawing));
  await openApp(page, app);

  await expectColour(page, app, "Dark");
  expect(await brightness(page, app)).toBe(await brightness(page, app, { outside: true }));
  expect((await app.drawing())!.files[fileId].mimeType).toBe("image/svg+xml");
});
