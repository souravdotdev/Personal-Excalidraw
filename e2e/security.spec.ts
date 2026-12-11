import { createDrawing, drawingWith } from "./api";
import { expect, test } from "./fixtures";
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
