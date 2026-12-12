import { expect, type Page } from "@playwright/test";
import type { App } from "./fixtures";

export interface IconResults {
  icons: { id: string; kind: string; name: string; set: string; category: string; iconify?: { licence: string } }[];
  total: number;
  iconifyUnreachable?: boolean;
}

export async function searchIcons(
  app: App,
  params: { q?: string; category?: string; offset?: number; limit?: number },
): Promise<IconResults> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const response = await fetch(`${app.url}/api/icons/search?${query}`, { headers: { "X-Excalidraw-App": "1" } });
  expect(response.status).toBe(200);
  return response.json();
}

export const ids = (result: { icons: { id: string }[] }) => result.icons.map((icon) => icon.id);

/** The AWS and Azure sets are downloaded while building, so their icons may be missing. */
export const isOptional = (id: string) => /^(aws|azure):/.test(id);

/** Everything in a category, a page at a time. */
export async function browseAll(app: App, category: string) {
  const all: IconResults["icons"] = [];
  for (let offset = 0, total = 1; offset < total; offset += 200) {
    const page = await searchIcons(app, { category, offset, limit: 200 });
    total = page.total;
    all.push(...page.icons);
  }
  return all;
}

export const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search icons" });
export const insertButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Insert ${name}`, exact: true });

export async function openIcons(page: Page) {
  await page.getByTitle("Icons", { exact: true }).click();
  await expect(searchBox(page)).toBeVisible();
}
