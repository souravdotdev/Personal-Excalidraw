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
