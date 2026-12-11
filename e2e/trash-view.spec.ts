import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { drawingWith, getTrash, trashed } from "./api";
import { entry, openApp, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

const trashView = (page: Page) => page.getByRole("dialog", { name: "Trash" });
const items = (page: Page) => trashView(page).getByRole("listitem");
const item = (page: Page, name: string) => items(page).filter({ has: page.getByText(name, { exact: true }) });
const originalPaths = async (app: App) => (await getTrash(app)).map((e: any) => e.originalPath);

async function openTrash(page: Page) {
  await sidebar(page).getByRole("button", { name: "Trash", exact: true }).click();
  await expect(trashView(page)).toBeVisible();
}

/** Opens the app with a folder and a drawing already in the trash. */
async function openWithTrash(page: Page, app: App) {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Auth/Login.excalidraw", drawingWith("login"));
  await app.write("Old/b.excalidraw", drawingWith("b"));
  await trashed(app, "Work/Auth/Login.excalidraw");
  await trashed(app, "Old");
  await openApp(page, app);
  await openTrash(page);
}

test("the trash shows each item, where it came from and when it was removed", async ({ page, app }) => {
  const meta = { originalPath: "Work/Auth/Login.excalidraw", kind: "drawing", reason: "deleted", trashedAt: "2001-03-04T12:00:00.000Z" };
  await app.write(".excalidraw-app/trash/one/meta.json", JSON.stringify(meta));
  await app.write(".excalidraw-app/trash/one/payload/Login.excalidraw", drawingWith("login"));
  await app.write("Old/b.excalidraw", drawingWith("b"));
  await trashed(app, "Old");
  await openApp(page, app);

  await openTrash(page);

  await expect(items(page)).toHaveCount(2);
  await expect(item(page, "Login")).toContainText("Drawing from Work/Auth");
  await expect(item(page, "Login")).toContainText("2001");
  await expect(item(page, "Old")).toContainText("Folder from the drawings folder");
});

test("a pre-edit copy is told apart from a deleted drawing", async ({ page, app }) => {
  const meta = { originalPath: "a.excalidraw", kind: "drawing", reason: "before-ai-edit", trashedAt: "2001-03-04T12:00:00.000Z" };
  await app.write(".excalidraw-app/trash/one/meta.json", JSON.stringify(meta));
  await app.write(".excalidraw-app/trash/one/payload/a.excalidraw", drawingWith("a"));
  await openApp(page, app);

  await openTrash(page);

  await expect(item(page, "a")).toContainText("before Claude's edit");
});

test("an item can be restored from the trash", async ({ page, app }) => {
  await openWithTrash(page, app);

  await item(page, "Login").getByRole("button", { name: "Restore" }).click();

  await expect(trashView(page).getByRole("status")).toHaveText("Restored Work/Auth/Login.excalidraw");
  await expect(items(page)).toHaveCount(1);
  await trashView(page).getByRole("button", { name: "Close" }).click();
  await expect(entry(page, "Work/Auth/Login.excalidraw")).toBeVisible();
  expect(await app.read("Work/Auth/Login.excalidraw")).toBe(drawingWith("login"));
});

test("restoring onto a taken name says what the item is called now", async ({ page, app }) => {
  await openWithTrash(page, app);
  await app.write("Work/Auth/Login.excalidraw", drawingWith("new"));

  await item(page, "Login").getByRole("button", { name: "Restore" }).click();

  await expect(trashView(page).getByRole("status")).toHaveText("Restored Work/Auth/Login (restored).excalidraw");
});

test("an item is only deleted for good once confirmed", async ({ page, app }) => {
  await openWithTrash(page, app);
  const login = item(page, "Login");

  await login.getByRole("button", { name: "Delete forever" }).click();
  await login.getByRole("button", { name: "Cancel" }).click();
  expect(await originalPaths(app)).toHaveLength(2);

  await login.getByRole("button", { name: "Delete forever" }).click();
  await login.getByRole("button", { name: "Yes, delete forever" }).click();

  await expect(items(page)).toHaveCount(1);
  expect(await originalPaths(app)).toEqual(["Old"]);
});

test("the trash is only emptied once confirmed", async ({ page, app }) => {
  await openWithTrash(page, app);

  await trashView(page).getByRole("button", { name: "Empty trash" }).click();
  await trashView(page).getByRole("button", { name: "Cancel" }).click();
  expect(await originalPaths(app)).toHaveLength(2);

  await trashView(page).getByRole("button", { name: "Empty trash" }).click();
  await trashView(page).getByRole("button", { name: "Yes, delete everything" }).click();

  await expect(trashView(page)).toContainText("The trash is empty");
  await expect(trashView(page).getByRole("button", { name: "Empty trash" })).toBeHidden();
  expect(await readdir(join(app.dir, ".excalidraw-app/trash"))).toEqual([]);
});

test("a failed restore says why", async ({ page, app }) => {
  await openWithTrash(page, app);
  // Gone since the list was shown, as if another tab had emptied the trash.
  for (const { id } of await getTrash(app)) {
    await fetch(`${app.url}/api/trash/${id}`, { method: "DELETE" });
  }

  await item(page, "Login").getByRole("button", { name: "Restore" }).click();

  await expect(trashView(page).getByRole("alert")).toContainText("isn't in the trash");
  await expect(trashView(page)).toContainText("The trash is empty");
});

test("the trash can be closed with Escape, and shows what was deleted since", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("b.excalidraw", drawingWith("b"));
  await openApp(page, app);
  await openTrash(page);
  await expect(trashView(page)).toContainText("The trash is empty");

  await page.keyboard.press("Escape");
  await expect(trashView(page)).toBeHidden();
  await trashed(app, "b.excalidraw");
  await openTrash(page);

  await expect(items(page)).toHaveCount(1);
});
