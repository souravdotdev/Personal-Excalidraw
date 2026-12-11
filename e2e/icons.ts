import { expect } from "@playwright/test";
import type { App } from "./fixtures";

export interface IconResults {
  icons: { id: string; name: string; set: string; category: string; iconify?: { licence: string } }[];
  total: number;
  iconifyUnreachable?: boolean;
}

export async function searchIcons(
  app: App,
  params: { q?: string; category?: string; offset?: number; limit?: number },
): Promise<IconResults> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const response = await fetch(`${app.url}/api/icons/search?${query}`);
  expect(response.status).toBe(200);
  return response.json();
}
