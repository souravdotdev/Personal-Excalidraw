import type { Page } from "@playwright/test";
import { openApp } from "./editor";
import { expect, test, type App } from "./fixtures";

const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search icons" });
const narwhal = (page: Page) =>
  page.getByRole("button", { name: "Insert narwhal (Material Design Icons, from Iconify, Apache 2.0)" });
const images = async (app: App) => (await app.drawing())?.elements.filter((e) => e.type === "image") ?? [];

async function search(page: Page, query: string) {
  await page.getByTitle("Icons", { exact: true }).click();
  await searchBox(page).fill(query);
}

test("an icon from Iconify is labelled with its licence, and still works offline once used", async ({
  page,
  app,
  iconify,
}) => {
  // Only the app's server may talk to Iconify.
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== app.url) outside.push(url.href);
  });
  await openApp(page, app);
  await page.waitForLoadState("networkidle");
  outside.length = 0;
  await search(page, "narwhal");

  await expect(page.getByText("Icons with a licence under them are from Iconify.")).toBeVisible();
  await expect(narwhal(page)).toContainText("Apache 2.0");
  await narwhal(page).click();

  await expect.poll(async () => (await images(app)).length).toBe(1);
  await expect.poll(async () => Object.keys((await app.drawing())!.files)).toHaveLength(1);
  expect(outside).toEqual([]);

  await iconify.stop();
  await openApp(page, app);
  await search(page, "narwhal");

  await expect(page.getByText("Iconify can't be reached, so only icons you've used before are shown.")).toBeVisible();
  await narwhal(page).click();
  await expect.poll(async () => (await images(app)).length).toBe(2);
});

test("being offline is said plainly", async ({ page, app, iconify }) => {
  await iconify.stop();
  await openApp(page, app);

  await search(page, "narwhal");

  await expect(
    page.getByText("No built-in icons match “narwhal”, and Iconify can't be reached. Check your internet connection."),
  ).toBeVisible();
});
