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
