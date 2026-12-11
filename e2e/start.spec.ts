import { readdir } from "node:fs/promises";
import { drawingWith } from "./api";
import { expect, test } from "./launcher";

// Each start builds and runs a container.
test.setTimeout(180_000);

test("the first run asks for a folder, starts the app and opens the browser", async ({ launcher }) => {
  const drawings = await launcher.folder("Drawings");
  await launcher.willChoose(drawings);

  const run = await launcher.start();

  expect(run.code, run.output).toBe(0);
  expect(await launcher.dialogs()).toBe(1);
  expect(await launcher.opened()).toEqual([`ready ${launcher.url}`]);
  const created = await fetch(`${launcher.url}/api/drawing?path=New.excalidraw`, {
    method: "POST",
    body: drawingWith("box"),
  });
  expect(created.status).toBe(201);
  expect(await readdir(drawings)).toContain("New.excalidraw");
});
