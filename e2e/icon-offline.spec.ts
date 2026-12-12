import { randomBytes } from "node:crypto";
import { docker, RUN_LABEL } from "./docker";
import { openApp } from "./editor";
import { expect, test } from "./fixtures";

test("the app finds and serves icons in a container with no network", async () => {
  const runId = process.env.E2E_RUN_ID!;
  const container = `excalidraw-e2e-${runId}-${randomBytes(4).toString("hex")}`;
  await docker("run", "-d", "--name", container, "--label", `${RUN_LABEL}=${runId}`, "--network", "none", process.env.E2E_IMAGE!);
  // With no network there is no port to publish, so ask from inside.
  const get = (path: string) =>
    docker("exec", container, "node", "-e", `fetch("http://127.0.0.1:3777${path}").then(async (r) => { if (!r.ok) process.exit(1); console.log(await r.text()); })`);
  try {
    await expect.poll(() => get("/api/health").catch(() => ""), { timeout: 20_000 }).toContain("ok");

    for (const [query, id] of [
      ["k8s", "logos:kubernetes"],
      ["gcs", "gcp:cloud-storage"],
      ["aws lambda", "aws:aws-lambda"],
      ["key vaults", "azure:key-vaults"],
      ["webhook", "tabler:webhook"],
    ]) {
      expect(JSON.parse(await get(`/api/icons/search?q=${query}`)).icons.map((i: { id: string }) => i.id)).toContain(id);
      expect(await get(`/api/icons/svg?id=${id}`)).toMatch(/^<svg /);
    }
  } finally {
    await docker("rm", "-f", container);
  }
});

test("searching and inserting need nothing from outside the app", async ({ page, app }) => {
  const outside: string[] = [];
  await page.route(
    (url) => url.protocol.startsWith("http") && url.origin !== app.url,
    (route) => {
      outside.push(route.request().url());
      return route.abort();
    },
  );
  await openApp(page, app);
  // Anything the editor itself asks for on load is not the icons' doing.
  await page.waitForLoadState("networkidle");
  outside.length = 0;

  await page.getByTitle("Icons", { exact: true }).click();
  // Typed key by key: the editor must not treat the letters as its shortcuts.
  await page.getByRole("searchbox", { name: "Search icons" }).pressSequentially("postgres");
  await page.getByRole("button", { name: "Insert postgresql (SVG Logos)", exact: true }).click();

  await expect.poll(async () => Object.keys((await app.drawing())?.files ?? {}).length).toBe(1);
  expect(outside).toEqual([]);
});
