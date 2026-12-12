import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { searchIcons } from "./icons";
import { expect, test, type App } from "./fixtures";

const getIcon = (app: App, id: string) =>
  fetch(`${app.url}/api/icons/svg?id=${encodeURIComponent(id)}`, { headers: { "X-Excalidraw-App": "1" } });

test("when nothing built in matches, Iconify's icons are offered with their licences", async ({ app }) => {
  const { icons, total } = await searchIcons(app, { q: "narwhal" });

  expect(total).toBe(2);
  expect(icons).toEqual([
    {
      id: "mdi:narwhal",
      kind: "image",
      name: "narwhal",
      set: "Material Design Icons",
      category: "iconify",
      iconify: { licence: "Apache 2.0" },
    },
    {
      id: "game-icons:narwhal",
      kind: "image",
      name: "narwhal",
      set: "Game Icons",
      category: "iconify",
      iconify: { licence: "CC BY 3.0" },
    },
  ]);
});

test("Iconify is left alone when something built in matches, or when only browsing", async ({ app, iconify }) => {
  await searchIcons(app, { q: "kubernetes" });
  await searchIcons(app, { q: "k8s" });
  await searchIcons(app, {});
  // Built in, just not in the chosen category.
  await searchIcons(app, { q: "react", category: "gcp" });
  // A chosen category holds built-in icons only.
  await searchIcons(app, { q: "narwhal", category: "gcp" });
  await fetch(`${app.url}/api/icons/svg?id=logos:kubernetes`);
  // A built-in shape: found by search, but not something with an SVG file.
  await searchIcons(app, { q: "load balancer" });
  expect((await getIcon(app, "system-design:load-balancer")).status).toBe(404);

  expect(iconify.requests).toEqual([]);
});

test("an Iconify icon can be fetched as a standalone SVG", async ({ app }) => {
  const response = await getIcon(app, "mdi:narwhal");

  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toContain("image/svg+xml");
  const svg = await response.text();
  expect(svg).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain('viewBox="0 0 24 24"');
  expect(svg).toContain('d="M22 5l-1 3v7h-6l-2 7H7l1-8l6-5z"');
});

test("an icon neither built in nor on Iconify is a 404", async ({ app }) => {
  for (const id of ["mdi:no-such-thing", "nope:narwhal", "mdi:../search", "mdi:a,b"]) {
    expect.soft((await getIcon(app, id)).status, id).toBe(404);
  }
});

test("scripts and references to elsewhere are stripped from what Iconify sends", async ({ app, iconify }) => {
  iconify.icons["mdi:hostile"] = `
    <script>alert("script element")</script>
    <SCRIPT href="https://evil.example/a.js"/>
    <path d="M1 1h2" onclick="alert(1)" OnLoad='alert(2)' fill="url(https://evil.example/fill.svg#a)"/>
    <path d="M2 2h2" style="fill: u&#x72;l('//evil.example/b.png')" filter="u\\72l(https://evil.example/c)"/>
    <style>@import "https://evil.example/d.css";</style>
    <style><![CDATA[ path { background: url(https://evil.example/e.png) } ]]></style>
    <style>@im<!-- split -->port "https://evil.example/f.css";</style>
    <image href="https://evil.example/g.png" width="1" height="1"/>
    <image xlink:href="data:image/svg+xml;base64,PHN2Zy8+" width="1" height="1"/>
    <use href="https://evil.example/h.svg#x"/>
    <use xlink:href="&#106;avascript:alert(3)"/>
    <a href="https://evil.example/link"><path d="M3 3h2"/></a>
    <foreignObject><iframe src="https://evil.example/frame"></iframe></foreignObject>
    <set attributeName="href" to="javascript:alert(4)"/>
    <feImage href="https://evil.example/i.png"/>
    <!DOCTYPE x SYSTEM "https://evil.example/dtd">
    <?xml-stylesheet href="https://evil.example/j.css"?>
  `;

  const response = await getIcon(app, "mdi:hostile");

  expect(response.status).toBe(200);
  const svg = await response.text();
  expect(svg).not.toMatch(/script|onclick|onload|evil\.example|@import|foreignObject|iframe|alert\(|svg\+xml;base64/i);
  // The drawing itself survives.
  expect(svg).toContain('d="M1 1h2"');
  expect(svg).toContain('d="M2 2h2"');
});

test("stripping leaves what an icon needs to look right", async ({ app, iconify }) => {
  iconify.icons["mdi:gradient"] =
    '<defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
    "<style>.a { fill: url(#g) }</style>" +
    '<path class="a" d="M0 0h24v24H0z"/><use href="#g"/><use xlink:href="#g"/>' +
    '<image width="1" height="1" href="data:image/png;base64,iVBORw0KGgo="/>' +
    "<title>Fish &amp; chips</title>";

  const svg = await (await getIcon(app, "mdi:gradient")).text();

  for (const kept of [
    '<linearGradient id="g">',
    'stop-color="#f00"',
    "<style>.a { fill: url(#g) }</style>",
    'class="a"',
    '<use href="#g">',
    'xlink:href="#g"',
    'href="data:image/png;base64,iVBORw0KGgo="',
    "<title>Fish &amp; chips</title>",
  ]) {
    expect.soft(svg).toContain(kept);
  }
});

const keepIcon = (app: App, id: string) =>
  fetch(`${app.url}/api/icons/keep?id=${encodeURIComponent(id)}`, { method: "POST" });

/** The contents of every file the app keeps for icons in the drawings folder. */
async function keptFiles(app: App): Promise<string[]> {
  const dir = ".excalidraw-app/icons";
  const names = await readdir(join(app.dir, dir)).catch(() => []);
  return Promise.all(names.map((name) => app.read(`${dir}/${name}`)));
}

test("a kept icon is saved in the drawings folder and found again with Iconify out of reach", async ({ app, iconify }) => {
  const online = await (await getIcon(app, "mdi:narwhal")).text();
  expect((await keepIcon(app, "mdi:narwhal")).status).toBe(204);

  const files = await keptFiles(app);
  expect(files).toHaveLength(1);
  expect(files[0]).toContain("M22 5l-1 3v7h-6l-2 7H7l1-8l6-5z");
  expect(files[0]).toContain("Apache 2.0");

  await iconify.stop();

  expect(await searchIcons(app, { q: "narwhal" })).toEqual({
    icons: [
      {
        id: "mdi:narwhal",
        kind: "image",
        name: "narwhal",
        set: "Material Design Icons",
        category: "iconify",
        iconify: { licence: "Apache 2.0" },
      },
    ],
    total: 1,
    iconifyUnreachable: true,
  });
  const offline = await getIcon(app, "mdi:narwhal");
  expect(offline.status).toBe(200);
  expect(await offline.text()).toBe(online);
  // Inserting it again works too.
  expect((await keepIcon(app, "mdi:narwhal")).status).toBe(204);
});

test("a kept icon is listed once, ahead of the rest of Iconify's", async ({ app }) => {
  await keepIcon(app, "game-icons:narwhal");

  const { icons } = await searchIcons(app, { q: "narwhal" });

  expect(icons.map((icon) => icon.id)).toEqual(["game-icons:narwhal", "mdi:narwhal"]);
});

test("only icons that need it are kept", async ({ app, iconify }) => {
  expect((await keepIcon(app, "logos:kubernetes")).status).toBe(204);
  expect((await keepIcon(app, "mdi:no-such-thing")).status).toBe(404);
  await iconify.stop();
  expect((await keepIcon(app, "mdi:narwhal")).status).toBe(502);

  expect(await keptFiles(app)).toEqual([]);
});

test("with Iconify out of reach, a search says so instead of failing",async ({ app, iconify }) => {
  await iconify.stop();

  expect(await searchIcons(app, { q: "narwhal" })).toEqual({ icons: [], total: 0, iconifyUnreachable: true });

  // Built-in icons are unaffected.
  expect((await searchIcons(app, { q: "kubernetes" })).total).toBeGreaterThan(0);

  const response = await getIcon(app, "mdi:narwhal");
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({
    error: "unreachable",
    message: "Iconify can't be reached. Check your internet connection.",
  });
});
