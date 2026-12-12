import { searchIcons } from "./icons";
import { expect, test } from "./fixtures";

const ids = (result: { icons: { id: string }[] }) => result.icons.map((icon) => icon.id);

test("one search covers tech logos and Google Cloud icons", async ({ app }) => {
  expect(ids(await searchIcons(app, { q: "kubernetes" }))).toEqual(
    expect.arrayContaining([
      "logos:kubernetes",
      "devicon:kubernetes",
      "simple-icons:kubernetes",
      "gcp:google-kubernetes-engine",
    ]),
  );
});

test("the closest names come first", async ({ app }) => {
  const found = ids(await searchIcons(app, { q: "React" }));
  expect(found.slice(0, 3)).toEqual(["logos:react", "devicon:react", "simple-icons:react"]);
});

test("words can be typed with spaces or run together", async ({ app }) => {
  expect(ids(await searchIcons(app, { q: "cloud run" }))).toContain("gcp:cloud-run");
  expect(ids(await searchIcons(app, { q: "node js" }))[0]).toBe("logos:nodejs-icon");
});

test("icons can be browsed by category, a page at a time", async ({ app }) => {
  const response = await fetch(`${app.url}/api/icons/categories`);
  expect(await response.json()).toEqual([
    { id: "tech", label: "Tech logos" },
    { id: "symbols", label: "Symbols" },
    { id: "gcp", label: "Google Cloud" },
    { id: "aws", label: "AWS" },
    { id: "azure", label: "Azure" },
    { id: "system-design", label: "System design" },
    { id: "wireframe", label: "Wireframe" },
  ]);

  const first = await searchIcons(app, { category: "gcp", limit: 50 });
  expect(first.total).toBeGreaterThan(200);
  expect(first.icons).toHaveLength(50);
  expect(first.icons.every((icon) => icon.id.startsWith("gcp:"))).toBe(true);

  const second = await searchIcons(app, { category: "gcp", limit: 50, offset: 50 });
  expect(ids(second).filter((id) => ids(first).includes(id))).toEqual([]);

  const tech = await searchIcons(app, { category: "tech" });
  expect(tech.icons.every((icon) => icon.category === "tech")).toBe(true);
});

test("a search can be limited to one category", async ({ app }) => {
  expect(ids(await searchIcons(app, { q: "kubernetes", category: "gcp" }))).toEqual([
    "gcp:google-kubernetes-engine",
  ]);
});

test("common nicknames find what they stand for", async ({ app }) => {
  // What someone types, and an icon they expect near the top.
  const expected = {
    k8s: "logos:kubernetes",
    postgres: "logos:postgresql",
    psql: "logos:postgresql",
    mongo: "logos:mongodb-icon",
    js: "logos:javascript",
    ts: "logos:typescript-icon",
    golang: "logos:go",
    py: "logos:python",
    tf: "logos:terraform-icon",
    gke: "gcp:google-kubernetes-engine",
    gcs: "gcp:cloud-storage",
  };
  for (const [nickname, id] of Object.entries(expected)) {
    const found = ids(await searchIcons(app, { q: nickname, limit: 5 }));
    expect.soft(found, `searching "${nickname}"`).toContain(id);
  }
});
