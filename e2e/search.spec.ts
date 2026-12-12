// Finding drawings by name and by the words inside them: the search the quick switcher uses.
import { drawingWith, FROM_APP } from "./api";
import { expect, test, type App } from "./fixtures";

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

/** A drawing whose text elements say `lines`; a deleted one says "Forgotten". */
const drawingSaying = (...lines: string[]) =>
  JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: [
      ...lines.map((text, i) => ({ id: `t${i}`, type: "text", x: 0, y: i * 30, width: 100, height: 25, text, originalText: text })),
      { id: "gone", type: "text", x: 0, y: 0, width: 10, height: 10, text: "Forgotten", isDeleted: true },
      { id: "box", type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
    ],
    appState: {},
    files: {},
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

test("a long line is shortened around the word that matched", async ({ app }) => {
  const long = `${"lorem ipsum ".repeat(20)}Kafka${" dolor sit".repeat(20)}`;
  await app.write("Long.excalidraw", drawingSaying(long));

  const [result] = (await (await search(app, "kafka")).json()).results;

  expect(result.excerpt).toContain("Kafka");
  expect(result.excerpt.length).toBeLessThan(120);
});
