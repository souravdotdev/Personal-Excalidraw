/** What Chrome reads to install the app on the Mac as CalidrawX. */
import type { Page } from "@playwright/test";
import { openApp } from "./editor";
import { expect, test } from "./fixtures";

test("the page is called CalidrawX, and a browser tab shows its icon", async ({ page, app }) => {
  await openApp(page, app);

  await expect(page).toHaveTitle("CalidrawX");
  const favicon = page.locator('link[rel="icon"]');
  await expect(favicon).toHaveAttribute("type", "image/svg+xml");
  const response = await page.request.get(await favicon.evaluate((link: HTMLLinkElement) => link.href));
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
});

/** The manifest the page links, as the app serves it. */
async function linkedManifest(page: Page) {
  const url = await page.locator('link[rel="manifest"]').evaluate((link: HTMLLinkElement) => link.href);
  const response = await page.request.get(url);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/manifest+json");
  return { url, manifest: await response.json() };
}

test("the app installs as CalidrawX, in a window of its own", async ({ page, app }) => {
  await openApp(page, app);

  const { manifest } = await linkedManifest(page);
  expect(manifest).toMatchObject({
    name: "CalidrawX",
    short_name: "CalidrawX",
    display: "standalone",
    id: "/",
    start_url: "/",
    scope: "/",
    background_color: "#121212",
  });

  // Chrome itself loads it under the app's security policy, and finds nothing wrong with it.
  const chrome = await page.context().newCDPSession(page);
  const { url, errors, data } = await chrome.send("Page.getAppManifest");
  expect(url).toBe(`${app.url}/manifest.webmanifest`);
  expect(errors).toEqual([]);
  expect(JSON.parse(data!)).toEqual(manifest);
});

test("every icon the app installs with is an image of the size it states", async ({ page, app }) => {
  await openApp(page, app);

  const { url, manifest } = await linkedManifest(page);
  expect(manifest.icons?.map((icon: { sizes: string }) => icon.sizes)).toEqual(["192x192", "512x512"]);
  for (const { src, sizes, type } of manifest.icons) {
    const icon = new URL(src, url).href;
    const loaded = await page.evaluate(async (address) => {
      const image = Object.assign(new Image(), { src: address });
      await image.decode();
      return `${image.naturalWidth}x${image.naturalHeight}`;
    }, icon);
    expect(loaded, src).toBe(sizes);
    expect((await page.request.get(icon)).headers()["content-type"], src).toBe(type);
  }
});
