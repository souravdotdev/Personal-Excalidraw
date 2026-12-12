import { searchIcons } from "./icons";
import { expect, test, type App } from "./fixtures";

async function elementsOf(app: App, id: string): Promise<{ type: string }[]> {
  const response = await fetch(`${app.url}/api/icons/elements?id=${encodeURIComponent(id)}`);
  expect(response.status, id).toBe(200);
  return (await response.json()).elements;
}

/** What someone types, and the hand-drawn shape they expect first. */
const SYSTEM_DESIGN = {
  server: "system-design:server",
  servers: "system-design:server",
  queue: "system-design:message-queue",
  "load balancer": "system-design:load-balancer",
  "load balancers": "system-design:load-balancer",
  cache: "system-design:cache",
  client: "system-design:client",
  clients: "system-design:client",
};

const WIREFRAME = {
  button: "wireframe:button",
  buttons: "wireframe:button",
  input: "wireframe:text-input",
  inputs: "wireframe:text-input",
  "browser frame": "wireframe:browser-frame",
  browser: "wireframe:browser-frame",
  "phone frame": "wireframe:phone-frame",
  phone: "wireframe:phone-frame",
};

for (const [title, expected] of [
  ["system design shapes can be searched for", SYSTEM_DESIGN],
  ["wireframe shapes can be searched for", WIREFRAME],
] as const) {
  test(title, async ({ app }) => {
    for (const [query, id] of Object.entries(expected)) {
      const [first] = (await searchIcons(app, { q: query })).icons;
      expect.soft(first, `searching "${query}"`).toMatchObject({ id, kind: "elements" });
    }
  });
}

test("logos are still found, and are marked as images", async ({ app }) => {
  const [first] = (await searchIcons(app, { q: "redis" })).icons;
  expect(first).toMatchObject({ id: "logos:redis", kind: "image" });
});

test("every built-in shape is made of native elements, not pictures", async ({ app }) => {
  for (const category of ["system-design", "wireframe"]) {
    const { icons, total } = await searchIcons(app, { category, limit: 200 });
    expect(total).toBeGreaterThan(20);
    for (const { id } of icons) {
      const types = (await elementsOf(app, id)).map((element) => element.type);
      expect(types.length, id).toBeGreaterThan(0);
      expect(types, id).not.toContain("image");
    }
  }
});

test("asking for the elements of something that isn't a shape says it isn't there", async ({ app }) => {
  for (const id of ["system-design:nothing", "logos:redis", ""]) {
    const response = await fetch(`${app.url}/api/icons/elements?id=${id}`);
    expect(response.status, id).toBe(404);
  }
});
