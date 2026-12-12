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

export const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Search icons" });
export const insertButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Insert ${name}`, exact: true });

export async function openIcons(page: Page) {
  await page.getByTitle("Icons", { exact: true }).click();
  await expect(searchBox(page)).toBeVisible();
}
