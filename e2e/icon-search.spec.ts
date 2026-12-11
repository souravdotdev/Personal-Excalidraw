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
