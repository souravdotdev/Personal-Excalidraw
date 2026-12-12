// Finding drawings by name and by the words inside them: the search the quick switcher uses.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { drawingSaying, drawingWith, FROM_APP, setDrawingsFolder, trashed } from "./api";
import { expect, test, type App } from "./fixtures";
import { rawStatus } from "./http";

/** What the quick switcher finds for `query`, best first. */
async function search(app: App, query: string, headers: Record<string, string> = FROM_APP) {
  return fetch(`${app.url}/api/search?q=${encodeURIComponent(query)}`, { headers });
}

const found = async (app: App, query: string) =>
  ((await (await search(app, query)).json()).results as { path: string }[]).map((result) => result.path);

test("a drawing is found by its name, even with a typo or skipped letters", async ({ app }) => {
  await app.write("Kubernetes cluster.excalidraw", drawingWith("a"));
  await app.write("Shopping list.excalidraw", drawingWith("b"));

  expect(await found(app, "kubernets")).toEqual(["Kubernetes cluster.excalidraw"]);
  expect(await found(app, "kuberentes")).toEqual(["Kubernetes cluster.excalidraw"]);
  expect(await found(app, "kbcls")).toEqual(["Kubernetes cluster.excalidraw"]);
});

test("a drawing is found by the words inside it, with its folder and the line that matched", async ({ app }) => {
  await app.write("Work/Pipeline.excalidraw", drawingSaying("Producers", "Events go through Kafka to the café"));
  await app.write("Other.excalidraw", drawingSaying("Nothing to see"));

  const { results } = await (await search(app, "kafka")).json();

  expect(results).toEqual([
    { path: "Work/Pipeline.excalidraw", name: "Pipeline", folder: "Work", match: "content", excerpt: "Events go through Kafka to the café" },
  ]);
  // Without minding accents or capitals; deleted text isn't there any more.
  expect(await found(app, "CAFE")).toEqual(["Work/Pipeline.excalidraw"]);
  expect(await found(app, "forgotten")).toEqual([]);
});

test("names that match come before drawings that only mention the words", async ({ app }) => {
  await app.write("Notes.excalidraw", drawingSaying("We should look at Kafka"));
  await app.write("Kafka.excalidraw", drawingSaying("Topics"));

  expect(await found(app, "kafka")).toEqual(["Kafka.excalidraw", "Notes.excalidraw"]);
});

test("every word typed has to match, so more words narrow the results", async ({ app }) => {
  await app.write("Queues.excalidraw", drawingSaying("Kafka and RabbitMQ"));
  await app.write("Streams.excalidraw", drawingSaying("Kafka streams"));

  expect((await found(app, "kafka")).sort()).toEqual(["Queues.excalidraw", "Streams.excalidraw"]);
  expect(await found(app, "kafka rabbit")).toEqual(["Queues.excalidraw"]);
  expect(await found(app, "kafka rabbit zebra")).toEqual([]);
});

test("the app's own data, the trash and exports are never found", async ({ app }) => {
  await app.write("Kafka.excalidraw", drawingSaying("Kafka"));
  await trashed(app, "Kafka.excalidraw");
  await app.write(".excalidraw-app/tmp/Kafka.excalidraw", drawingSaying("Kafka"));
  await app.write(".hidden/Kafka.excalidraw", drawingSaying("Kafka"));
  await app.write("Kafka.excalidraw.svg", "<svg>Kafka</svg>");
  await app.write("Kafka.excalidraw.png", "Kafka");
  await app.write("Real.excalidraw", drawingSaying("Kafka"));

  expect(await found(app, "kafka")).toEqual(["Real.excalidraw"]);
});

test("drawings added, changed or removed outside the app are found as they are now", async ({ app }) => {
  await app.write("Pipeline.excalidraw", drawingSaying("Kafka"));
  expect(await found(app, "kafka")).toEqual(["Pipeline.excalidraw"]);

  await app.write("Pipeline.excalidraw", drawingSaying("Pulsar"));
  await app.write("Added.excalidraw", drawingSaying("Kafka too"));
  expect(await found(app, "kafka")).toEqual(["Added.excalidraw"]);
  expect(await found(app, "pulsar")).toEqual(["Pipeline.excalidraw"]);

  await rm(join(app.dir, "Added.excalidraw"));
  expect(await found(app, "kafka")).toEqual([]);
});

test("search follows a switch of the drawings folder", async ({ app }) => {
  await app.write("Mine.excalidraw", drawingSaying("Kafka"));
  await mkdir(join(app.home, "Other"));
  await app.write("../Other/Theirs.excalidraw", drawingSaying("Kafka"));
  expect(await found(app, "kafka")).toEqual(["Mine.excalidraw"]);

  await setDrawingsFolder(app, join(app.home, "Other"));

  expect(await found(app, "kafka")).toEqual(["Theirs.excalidraw"]);
});

test("search answers only the app's own page, and keeps the Host guard", async ({ app }) => {
  await app.write("Kafka.excalidraw", drawingWith("a"));

  expect((await search(app, "kafka", {})).status).toBe(403);
  expect(await rawStatus(`${app.url}/api/search?q=kafka`, { ...FROM_APP, Host: "evil.example" })).toBe(403);
});

test("search stays quick with hundreds of drawings", async ({ app }) => {
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i} about services and queues`);
  for (let i = 0; i < 400; i++) {
    await app.write(`Folder ${i % 10}/Drawing ${i}.excalidraw`, drawingSaying(...lines, i === 123 ? "Kafka" : "Pulsar"));
  }
  // The first search reads every drawing; later ones only look at what changed.
  expect(await found(app, "kafka")).toEqual(["Folder 3/Drawing 123.excalidraw"]);

  // Measured against listing the folder, which every search has to do anyway,
  // so that a busy machine slows both alike. Reading every drawing again would not keep up.
  const timed = async (request: () => Promise<unknown>) => {
    const start = performance.now();
    for (let i = 0; i < 4; i++) await request();
    return (performance.now() - start) / 4;
  };
  const listing = await timed(() => fetch(`${app.url}/api/tree`).then((r) => r.json()));
  const queries = ["kafka", "drawing 12", "services queues", "pulsar line 39"];
  let next = 0;
  const searching = await timed(() => found(app, queries[next++]));

  expect(searching).toBeLessThan(listing * 2 + 100);
  expect(searching).toBeLessThan(1000);
});

test("a long line is shortened around the word that matched", async ({ app }) => {
  const long = `${"lorem ipsum ".repeat(20)}Kafka${" dolor sit".repeat(20)}`;
  await app.write("Long.excalidraw", drawingSaying(long));

  const [result] = (await (await search(app, "kafka")).json()).results;

  expect(result.excerpt).toContain("Kafka");
  expect(result.excerpt.length).toBeLessThan(120);
});
