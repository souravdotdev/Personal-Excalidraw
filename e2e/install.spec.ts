/** What Chrome reads to install the app on the Mac as CalidrawX. */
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
