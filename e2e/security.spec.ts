import { createDrawing, drawingWith } from "./api";
import { openApp } from "./editor";
import { expect, test } from "./fixtures";
import { insertButton, openIcons, searchBox } from "./icons";
import { rawStatus } from "./http";

// A page that rebinds its own domain to 127.0.0.1 still sends that domain as Host.
for (const host of ["evil.example", "evil.example:3777", "localhost.evil.example", "192.168.1.20:3777"]) {
  test(`a request for the host ${host} is rejected`, async ({ app }) => {
    for (const path of ["/", "/api/health", "/api/drawing?path=Untitled.excalidraw", "/no-such-route"]) {
      expect(await rawStatus(app.url + path, { Host: host }), path).toBe(403);
    }
  });
}

test("the app answers to its local names", async ({ app }) => {
  const { port } = new URL(app.url);

  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, `LocalHost:${port}`]) {
    expect(await rawStatus(`${app.url}/api/health`, { Host: host }), host).toBe(200);
  }
});

test("an icon keeps its stricter policy on top of the app's", async ({ app }) => {
  const response = await fetch(`${app.url}/api/icons/svg?id=logos:react`);

  const policy = response.headers.get("Content-Security-Policy");
  expect(policy).toContain("sandbox");
  expect(policy).toContain("frame-ancestors 'none'");
});

const FOREIGN_ORIGINS = {
  "another site": () => "https://evil.example",
  "another local app": () => "http://localhost:1",
  "an opaque origin": () => "null",
  "https on our own address": (url: string) => url.replace("http:", "https:"),
};

for (const [who, origin] of Object.entries(FOREIGN_ORIGINS)) {
  test(`${who} cannot change anything`, async ({ app }) => {
    const headers = { Origin: origin(app.url) };
    await createDrawing(app, drawingWith("mine"));
    const before = await app.read();

    const create = await fetch(`${app.url}/api/drawing?path=new.excalidraw`, { method: "POST", headers, body: before });
    expect(create.status).toBe(403);
    // Every method and path, including routes that don't exist yet.
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const path of ["/api/drawing?path=Untitled.excalidraw", "/api/anything", "/mcp"]) {
        expect(await rawStatus(app.url + path, headers, method), `${method} ${path}`).toBe(403);
      }
    }

    expect(await app.drawing("new.excalidraw")).toBeNull();
    expect(await app.read()).toBe(before);
  });
}

const handshake = (headers: Record<string, string>) => ({
  Connection: "Upgrade",
  Upgrade: "websocket",
  "Sec-WebSocket-Version": "13",
  "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
  ...headers,
});

test("WebSocket connections from other origins and hosts are rejected", async ({ app }) => {
  for (const path of ["/ws", "/", "/api/health"]) {
    for (const origin of Object.values(FOREIGN_ORIGINS)) {
      expect(await rawStatus(app.url + path, handshake({ Origin: origin(app.url) })), path).toBe(403);
    }
    expect(await rawStatus(app.url + path, handshake({ Host: "evil.example" })), path).toBe(403);
  }
});

test("a WebSocket connection from the app's own page is not rejected", async ({ app }) => {
  // Nothing listens on it yet, so all that matters is that the guard lets it past.
  expect(await rawStatus(`${app.url}/ws`, handshake({ Origin: app.url }))).not.toBe(403);
  // And the server is still up.
  expect((await fetch(`${app.url}/api/health`)).status).toBe(200);
});

test("the app's own pages can make changes under either local name", async ({ app }) => {
  const { port } = new URL(app.url);

  for (const [i, origin] of [`http://127.0.0.1:${port}`, `http://localhost:${port}`].entries()) {
    const response = await fetch(`${origin}/api/drawing?path=${i}.excalidraw`, {
      method: "POST",
      headers: { Origin: origin },
      body: drawingWith("mine"),
    });
    expect(response.status, origin).toBe(201);
  }
});

test("a plain GET, as a web page can make, never reaches Iconify; the app's own request does", async ({ app, iconify }) => {
  // A page on another site can make the browser send these, but not add a header.
  const svg = await fetch(`${app.url}/api/icons/svg?id=mdi:narwhal`);
  const search = await fetch(`${app.url}/api/icons/search?q=narwhal`);

  expect(svg.status).toBe(404);
  expect((await search.json()).total).toBe(0);
  expect(iconify.requests).toEqual([]);

  const own = { "X-Excalidraw-App": "1" };
  expect((await fetch(`${app.url}/api/icons/svg?id=mdi:narwhal`, { headers: own })).status).toBe(200);
  expect((await (await fetch(`${app.url}/api/icons/search?q=narwhal`, { headers: own })).json()).total).toBe(2);
});

test("the icon sidebar still shows Iconify's pictures", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("narwhal");

  const picture = insertButton(page, "narwhal (Material Design Icons, from Iconify, Apache 2.0)").locator("img");
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});
