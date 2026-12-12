import { openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";
import { insertButton, openIcons, searchBox } from "./icons";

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

test("one undo takes an inserted icon out again", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("redis");
  await insertButton(page, "redis (SVG Logos)").click();
  await expect.poll(async () => (await images(app)).length).toBe(1);

  await page.keyboard.press("ControlOrMeta+z");

  await expect.poll(async () => (await images(app)).length).toBe(0);
});

test("editing the search leaves the drawing alone", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("redis");
  await insertButton(page, "redis (SVG Logos)").click();
  await expect.poll(async () => (await images(app)).length).toBe(1);

  // The new icon is still selected, and these keys delete a selection.
  await searchBox(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await expect(searchBox(page)).toHaveValue("redi");
  await searchBox(page).fill("");
  await expect(searchBox(page)).toHaveValue("");

  await expect(saveStatus(page)).toHaveText("Saved");
  expect(await images(app)).toHaveLength(1);
});

test("icons inserted one after another don't hide each other", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("redis");

  await insertButton(page, "redis (SVG Logos)").click();
  await expect.poll(async () => (await images(app)).length).toBe(1);
  await insertButton(page, "redis (SVG Logos)").click();
  await expect.poll(async () => (await images(app)).length).toBe(2);
  // The artwork is stored once.
  expect(Object.keys((await app.drawing())!.files)).toHaveLength(1);
  // A wider icon, which would cover the others if it only avoided their corners.
  await searchBox(page).fill("mongodb");
  await insertButton(page, "mongodb (SVG Logos)").click();
  await expect.poll(async () => (await images(app)).length).toBe(3);

  const centres = (await images(app)).map((e) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 }));
  for (const [before, after] of [centres.slice(0, 2), centres.slice(1, 3)]) {
    expect(after.x - before.x).toBeGreaterThan(10);
    expect(after.y - before.y).toBeGreaterThan(10);
  }
});

test("icons can be browsed by category", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  const categories = page.getByRole("group", { name: "Icon category" });
  const results = page.getByRole("button", { name: /^Insert / });

  await categories.getByRole("button", { name: "Google Cloud" }).click();

  await expect(categories.getByRole("button", { name: "Google Cloud" })).toHaveAttribute("aria-pressed", "true");
  await expect(results.first()).toHaveAccessibleName(/\(Google Cloud\)$/);
  await expect(results).toHaveCount(60);

  await page.getByRole("button", { name: "Show more" }).click();
  await expect(results).toHaveCount(120);

  // A search stays inside the chosen category.
  await searchBox(page).fill("kubernetes");
  await expect(results).toHaveCount(1);
  await expect(results).toHaveAccessibleName("Insert google kubernetes engine (Google Cloud)");

  await categories.getByRole("button", { name: "All" }).click();
  await expect(insertButton(page, "kubernetes (SVG Logos)")).toBeVisible();
});

test("a search with no matches says so", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);

  await searchBox(page).fill("zzzznothing");

  await expect(page.getByText("No icons match “zzzznothing”")).toBeVisible();
});

const liveElements = async (app: App) => ((await app.drawing())?.elements ?? []).filter((e) => !e.isDeleted);

test("an icon is added with its name under it, in Excalidraw's hand-drawn font, grouped with it", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("postgresql");

  await insertButton(page, "postgresql (SVG Logos)").click();

  await expect.poll(async () => (await liveElements(app)).length).toBe(2);
  const elements = await liveElements(app);
  const image = elements.find((e) => e.type === "image");
  const label = elements.find((e) => e.type === "text");
  expect(label.text).toBe("PostgreSQL");
  // Excalifont, Excalidraw's own hand-drawn font.
  expect(label.fontFamily).toBe(5);
  expect(label.y).toBeGreaterThan(image.y + image.height);
  expect(label.x + label.width / 2).toBeCloseTo(image.x + image.width / 2, 0);
  // Grouped, so that they move together.
  expect(image.groupIds).toHaveLength(1);
  expect(label.groupIds).toEqual(image.groupIds);
});

test("one undo takes an icon out together with its name", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("redis");
  await insertButton(page, "redis (SVG Logos)").click();
  await expect.poll(async () => (await liveElements(app)).length).toBe(2);

  await page.keyboard.press("ControlOrMeta+z");

  await expect.poll(async () => (await liveElements(app)).length).toBe(0);
});
