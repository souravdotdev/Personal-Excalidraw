import { expect, test } from "./fixtures";
import type { App } from "./fixtures";

const getIcon = (app: App, id: string) => fetch(`${app.url}/api/icons/svg?id=${encodeURIComponent(id)}`);

test("an icon can be fetched as a standalone SVG", async ({ app }) => {
  for (const id of ["logos:kubernetes", "devicon:react", "simple-icons:redis", "gcp:cloud-run"]) {
    const response = await getIcon(app, id);
    expect.soft(response.status, id).toBe(200);
    expect.soft(response.headers.get("Content-Type"), id).toContain("image/svg+xml");
    const svg = await response.text();
    expect.soft(svg, id).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect.soft(svg, id).toMatch(/viewBox="[\d. -]+"/);
  }
});

test("asking for an icon that doesn't exist is a 404", async ({ app }) => {
  for (const id of ["logos:no-such-thing", "nope:react", "react", ""]) {
    const response = await getIcon(app, id);
    expect.soft(response.status, id).toBe(404);
    expect.soft((await response.json()).error, id).toBe("not-found");
  }
});
