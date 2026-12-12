import { readdir } from "node:fs/promises";
import { drawingWith, FROM_APP } from "./api";
import { chooseAction, drawRectangle, entry, expectOpen, openApp, openDrawing, sidebar } from "./editor";
import { expect, test } from "./fixtures";
import { SEEDED_DRAWING } from "./seed";

test("a drawing is duplicated, images and all, and the copy can be opened", async ({ page, app }) => {
  await app.write("Work/Plan.excalidraw", SEEDED_DRAWING);
  await openApp(page, app);

  await chooseAction(page, "Work/Plan.excalidraw", "Duplicate");

  await expect(entry(page, "Work/Plan copy.excalidraw")).toBeVisible();
  expect(await app.read("Work/Plan copy.excalidraw")).toBe(SEEDED_DRAWING);
  expect(await app.read("Work/Plan.excalidraw")).toBe(SEEDED_DRAWING);
  await openDrawing(page, "Work/Plan copy.excalidraw");
  await expectOpen(page, "Work/Plan copy.excalidraw");
});

test("duplicating the open drawing copies what is on screen, even if not saved yet", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("original"));
  await openApp(page, app);
  await expectOpen(page, "Plan.excalidraw");

  await drawRectangle(page);
  await chooseAction(page, "Plan.excalidraw", "Duplicate");

  await expect(entry(page, "Plan copy.excalidraw")).toBeVisible();
  expect((await app.drawing("Plan copy.excalidraw"))!.elements).toHaveLength(2);
  await expectOpen(page, "Plan.excalidraw");
});

test("only drawings can be duplicated", async ({ page, app }) => {
  await app.write("Work/a.excalidraw", drawingWith("a"));
  await openApp(page, app);

  await sidebar(page).getByRole("button", { name: "Actions for Work" }).click();

  await expect(sidebar(page).getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await expect(sidebar(page).getByRole("menuitem", { name: "Duplicate" })).toHaveCount(0);
  const response = await fetch(`${app.url}/api/duplicate?path=Work`, { method: "POST", headers: FROM_APP });
  expect(response.status).toBe(400);
  expect(await readdir(app.dir)).not.toContain("Work copy");
});

test("only the app itself may duplicate", async ({ app }) => {
  await app.write("a.excalidraw", drawingWith("a"));

  const response = await fetch(`${app.url}/api/duplicate?path=a.excalidraw`, { method: "POST" });

  expect(response.status).toBe(403);
  expect((await readdir(app.dir)).filter((name) => !name.startsWith("."))).toEqual(["a.excalidraw"]);
});

test("a copy takes the next free name and never overwrites", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("original"));
  await app.write("Plan copy.excalidraw", drawingWith("earlier copy"));
  await openApp(page, app);

  await chooseAction(page, "Plan.excalidraw", "Duplicate");
  await expect(entry(page, "Plan copy 2.excalidraw")).toBeVisible();
  await chooseAction(page, "Plan.excalidraw", "Duplicate");
  await expect(entry(page, "Plan copy 3.excalidraw")).toBeVisible();

  expect(await app.read("Plan copy.excalidraw")).toBe(drawingWith("earlier copy"));
  expect(await app.read("Plan copy 2.excalidraw")).toBe(drawingWith("original"));
  expect(await app.read("Plan copy 3.excalidraw")).toBe(drawingWith("original"));
});
