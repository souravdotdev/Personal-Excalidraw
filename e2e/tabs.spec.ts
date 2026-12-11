// Only one tab edits at a time.
import type { Page } from "@playwright/test";
import { drawingWith, getTree } from "./api";
import { drawRectangle, entry, openApp, openDrawing, saveStatus, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

const useHere = (page: Page) => page.getByRole("button", { name: "Use here" });

const viewOnlyNotice = (page: Page) => page.getByText("this one is view-only");

async function expectViewOnly(page: Page) {
  await expect(viewOnlyNotice(page)).toBeVisible();
  await expect(useHere(page)).toBeVisible();
}

async function expectEditing(page: Page) {
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeVisible();
  await expect(viewOnlyNotice(page)).toBeHidden();
}

const elementCount = async (app: App, path = DEFAULT_DRAWING) => (await app.drawing(path))?.elements.length;

/** Opens the app in two tabs; the second is the newer one. */
async function openTwice(first: Page, app: App) {
  await openApp(first, app);
  await expectEditing(first);
  const second = await first.context().newPage();
  await openApp(second, app);
  return second;
}

test("the newest tab edits, and the others become view-only", async ({ page: first, app }) => {
  const second = await openTwice(first, app);

  await expectViewOnly(first);
  await expectEditing(second);
  await drawRectangle(second);
  await expect.poll(() => elementCount(app)).toBe(1);

  const third = await first.context().newPage();
  await openApp(third, app);

  await expectEditing(third);
  await expectViewOnly(second);
  await expectViewOnly(first);
});

test("a view-only tab can't change the drawing", async ({ page: first, app }) => {
  await openTwice(first, app);
  await expectViewOnly(first);
  const stamp = await app.fileStamp();

  await first.bringToFront();
  await drawRectangle(first);
  // Toggles the grid, which the editor allows even when it's view-only.
  await first.keyboard.press("ControlOrMeta+Quote");
  // Longer than the autosave delay.
  await first.waitForTimeout(2000);

  expect(await app.fileStamp()).toBe(stamp);
  await expect(sidebar(first).getByRole("button", { name: "New drawing" })).toBeHidden();
  await expect(sidebar(first).getByRole("button", { name: /^Actions for/ })).toHaveCount(0);
  await expect(sidebar(first).getByRole("button", { name: "Trash" })).toBeHidden();
  await expect(first.getByRole("button", { name: "Icons" })).toBeHidden();
});

test("a view-only tab can still look at drawings, and follows changes", async ({ page: first, app }) => {
  await app.write("Other.excalidraw", drawingWith("other"));
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  const second = await openTwice(first, app);
  await expectViewOnly(first);

  await openDrawing(first, "Other.excalidraw");
  await expectViewOnly(first);
  // Made in the active tab.
  await second.getByRole("navigation", { name: "Drawings" }).getByRole("button", { name: "New drawing" }).click();
  await second.getByPlaceholder("Drawing name").fill("Fresh");
  await second.getByPlaceholder("Drawing name").press("Enter");

  await expect(entry(first, "Fresh.excalidraw")).toBeVisible();
});

test("a tab saves what it has before another takes over", async ({ page: first, app }) => {
  await first.clock.install();
  await openApp(first, app);
  await expect(saveStatus(first)).toHaveText("Saved");
  await drawRectangle(first);
  // Freezes the first tab's timers, so autosave can't be what saves it.
  await first.clock.pauseAt(new Date(Date.now() + 200));
  expect(await elementCount(app)).toBe(0);

  const second = await first.context().newPage();
  await openApp(second, app);

  expect(await elementCount(app)).toBe(1);
  // And the new tab builds on it. (The clock is shared, so it needs it running.)
  await second.clock.resume();
  await drawRectangle(second, 700, 500);
  await expect.poll(() => elementCount(app)).toBe(2);
  expect((await getTree(app)).map((node: { path: string }) => node.path)).toEqual([DEFAULT_DRAWING]);
});

test("Use here moves editing back, with the latest version", async ({ page: first, app }) => {
  const second = await openTwice(first, app);
  await drawRectangle(second);
  await expect.poll(() => elementCount(app)).toBe(1);

  await first.bringToFront();
  await useHere(first).click();

  await expectEditing(first);
  await expectViewOnly(second);
  await drawRectangle(first, 700, 500);
  // Both rectangles: the first tab started from what the second had saved.
  await expect.poll(() => elementCount(app)).toBe(2);
  await expect(saveStatus(first)).toHaveText("Saved");
  expect(await getTree(app)).toHaveLength(1);
});

test("when the active tab is closed, another can take over", async ({ page: first, app }) => {
  const second = await openTwice(first, app);
  await expectViewOnly(first);

  await second.close();
  await useHere(first).click();

  await expectEditing(first);
  await drawRectangle(first);
  await expect.poll(() => elementCount(app)).toBe(1);
});

test("reloading a view-only tab makes it the active one", async ({ page: first, app }) => {
  const second = await openTwice(first, app);
  await expectViewOnly(first);

  await first.reload();

  await expectEditing(first);
  await expectViewOnly(second);
});

/** A stand-in for a tab, speaking to the server directly. */
async function fakeTab(app: App) {
  const socket = new WebSocket(`${app.url.replace("http", "ws")}/ws`);
  const received: { type: string; name?: string; id?: number }[] = [];
  socket.onmessage = ({ data }) => received.push(JSON.parse(String(data)));
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.send(JSON.stringify({ type: "claim" }));
  await expect.poll(() => received).toContainEqual({ type: "active" });
  return { socket, received };
}

test("the server asks the active tab to let go before handing over", async ({ page, app }) => {
  const old = await fakeTab(app);

  const opening = page.goto(app.url);
  await expect.poll(() => old.received.find((message) => message.name === "release")).toBeDefined();
  await opening;
  // Not before the old one has answered.
  await page.waitForTimeout(1000);
  await expect(page.locator("canvas.excalidraw__canvas.interactive")).toBeHidden();

  const { id } = old.received.find((message) => message.name === "release")!;
  old.socket.send(JSON.stringify({ type: "response", id, result: null }));

  await expectEditing(page);
  old.socket.close();
});

test("a tab that doesn't answer doesn't stop another taking over", async ({ page, app }) => {
  const frozen = await fakeTab(app);

  await openApp(page, app);

  await expectEditing(page);
  frozen.socket.close();
});
