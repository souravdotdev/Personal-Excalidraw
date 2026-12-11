import type { Page } from "@playwright/test";
import { drawRectangle, openApp } from "./editor";
import { expect, test, type App } from "./fixtures";
import { insertButton, openIcons, searchBox } from "./icons";
import { watchForLeaks } from "./leaks";

const LIBRARY = ".excalidraw-app/library.excalidrawlib";

/** The elements of each item in the library file; null while there is no file. */
async function savedItems(app: App): Promise<{ type: string }[][] | null> {
  try {
    return JSON.parse(await app.read(LIBRARY)).libraryItems.map((item: any) => item.elements);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const savedTypes = async (app: App) => (await savedItems(app))?.map((item) => item.map((e) => e.type).join()).sort();

const elements = async (app: App) => (await app.drawing())?.elements.filter((e) => !e.isDeleted) ?? [];

/** Draws a shape and saves it to the library from its right-click menu. */
async function saveOwnShape(page: Page, tool: "r" | "o" = "r") {
  await page.keyboard.press(tool);
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(800, 400, { steps: 5 });
  await page.mouse.up();
  await page.mouse.click(720, 300, { button: "right" });
  await page.getByText("Add to library").click();
}

const libraryItems = (page: Page) => page.locator(".layer-ui__library .library-unit__dragger");

async function openLibrary(page: Page) {
  await page.locator(".sidebar-trigger", { hasText: "Library" }).click();
  await expect(page.locator(".layer-ui__library")).toBeVisible();
}

const item = (id: string, type: string) => ({
  id,
  status: "unpublished",
  created: 1,
  elements: [
    {
      id: `${id}-element`,
      type,
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      angle: 0,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 2,
      strokeStyle: "solid",
      roughness: 1,
      opacity: 100,
      groupIds: [],
      seed: 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
    },
  ],
});

const libraryFile = (...libraryItems: unknown[]) => JSON.stringify({ type: "excalidrawlib", version: 2, libraryItems });

test("a shape saved to the library is kept in the drawings folder", async ({ page, app }) => {
  await openApp(page, app);

  await saveOwnShape(page);

  await expect.poll(() => savedTypes(app)).toEqual(["rectangle"]);
});

test("the library is still there in a browser that has never seen it", async ({ page, app, browser }) => {
  await openApp(page, app);
  await saveOwnShape(page);
  await expect.poll(() => savedTypes(app)).toEqual(["rectangle"]);
  await page.close();

  // Nothing carries over: no local storage, no IndexedDB.
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const leaks = await watchForLeaks(context);
  const fresh = await context.newPage();
  await openApp(fresh, app);
  await openLibrary(fresh);

  await expect(libraryItems(fresh)).toHaveCount(1);
  const before = (await elements(app)).length;
  await libraryItems(fresh).click();
  await expect.poll(async () => (await elements(app)).length).toBe(before + 1);
  expect(leaks).toEqual([]);
  await context.close();
});

test("adding the built-in shapes never removes the user's own", async ({ page, app }) => {
  await app.write(LIBRARY, libraryFile(item("mine", "diamond")));
  await openApp(page, app);

  await openIcons(page);
  await searchBox(page).fill("load balancer");
  await insertButton(page, "load balancer (System design)").click();
  await searchBox(page).fill("phone frame");
  await insertButton(page, "phone frame (Wireframe)").click();
  await expect.poll(async () => (await elements(app)).length).toBeGreaterThan(5);
  expect(await savedTypes(app)).toEqual(["diamond"]);

  await openApp(page, app);
  await openLibrary(page);
  await expect(libraryItems(page)).toHaveCount(1);
});

test("saving another shape adds to what is already in the library", async ({ page, app }) => {
  await app.write(LIBRARY, libraryFile(item("mine", "diamond")));
  await openApp(page, app);
  await openLibrary(page);
  await expect(libraryItems(page)).toHaveCount(1);
  await page.keyboard.press("Escape");

  await saveOwnShape(page, "o");

  await expect.poll(() => savedTypes(app)).toEqual(["diamond", "ellipse"]);
});

test("a damaged library file is reported and left as it is", async ({ page, app }) => {
  await app.write(LIBRARY, "{ this is not a library");
  await openApp(page, app);

  await saveOwnShape(page);

  await expect(page.getByText(/Couldn't save library/)).toBeVisible();
  expect(await app.read(LIBRARY)).toBe("{ this is not a library");
});

test("the library is empty to begin with, and only a library can be saved over it", async ({ app }) => {
  const url = `${app.url}/api/library`;
  expect(await (await fetch(url)).json()).toEqual({ type: "excalidrawlib", version: 2, libraryItems: [] });

  await app.write(LIBRARY, libraryFile(item("mine", "diamond")));
  for (const body of ["", "nonsense", "{}", `{"type":"excalidraw","elements":[]}`, libraryFile({ id: "no-elements" })]) {
    const response = await fetch(url, { method: "PUT", body });
    expect(response.status, body).toBe(400);
  }
  expect(await savedTypes(app)).toEqual(["diamond"]);
});
