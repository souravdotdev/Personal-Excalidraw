import type { Page } from "@playwright/test";
import { openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";

const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search icons" });
const insertButton = (page: Page, name: string) => page.getByRole("button", { name: `Insert ${name}`, exact: true });

async function openIcons(page: Page) {
  await page.getByTitle("Icons", { exact: true }).click();
  await expect(searchBox(page)).toBeVisible();
}

const images = async (app: App) => (await app.drawing())?.elements.filter((e) => e.type === "image" && !e.isDeleted) ?? [];

/** The SVG source embedded in the drawing's file for an image element. */
async function embeddedSvg(app: App, fileId: string): Promise<string> {
  const { dataURL } = (await app.drawing())!.files[fileId];
  const [header, data] = dataURL.split(",");
  expect(header).toBe("data:image/svg+xml;base64");
  return Buffer.from(data, "base64").toString("utf8");
}

/** A drawing command from the icon's artwork, to recognise it by. */
async function artworkOf(app: App, id: string): Promise<string> {
  const svg = await (await fetch(`${app.url}/api/icons/svg?id=${id}`)).text();
  return svg.match(/ d="[^"]+"/)![0];
}

test("one click on a search result adds the icon to the drawing, embedded in its file", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("kubernetes");

  await insertButton(page, "kubernetes (SVG Logos)").click();

  await expect.poll(async () => (await images(app)).length).toBe(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const [image] = await images(app);
  await expect.poll(async () => Object.keys((await app.drawing())!.files)).toEqual([image.fileId]);
  expect(await embeddedSvg(app, image.fileId)).toContain(await artworkOf(app, "logos:kubernetes"));
  expect(image.width).toBeGreaterThan(40);
  expect(image.height).toBeGreaterThan(40);

  // It is still there after a reload.
  await openApp(page, app);
  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await images(app)).toHaveLength(1);
});
