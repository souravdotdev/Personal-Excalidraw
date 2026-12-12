import { openApp, saveStatus } from "./editor";
import { expect, test, type App } from "./fixtures";
import { insertButton, openIcons, searchBox } from "./icons";

const elements = async (app: App) => (await app.drawing())?.elements.filter((e) => !e.isDeleted) ?? [];

test("one click on a shape adds it to the drawing as native, grouped elements", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("load balancer");
  // The tile shows what the shape looks like.
  await expect(insertButton(page, "load balancer (System design)").locator("img")).toBeVisible();

  await insertButton(page, "load balancer (System design)").click();

  await expect.poll(async () => (await elements(app)).length).toBeGreaterThan(1);
  await expect(saveStatus(page)).toHaveText("Saved");
  const inserted = await elements(app);
  expect(inserted.map((e) => e.type)).toEqual(expect.arrayContaining(["rectangle", "ellipse", "arrow", "text"]));
  expect(inserted.map((e) => e.type)).not.toContain("image");
  expect(inserted.filter((e) => e.type === "text").map((e) => e.text.replace(/\s+/g, " "))).toContain("Load Balancer");
  // They move as one.
  const shared = inserted[0].groupIds.at(-1);
  expect(shared).toBeTruthy();
  expect(inserted.every((e) => e.groupIds.at(-1) === shared)).toBe(true);
});

test("an inserted shape can be edited like anything drawn by hand", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("button");
  await insertButton(page, "button (Wireframe)").click();
  await expect.poll(async () => (await elements(app)).length).toBe(2);
  const before = await elements(app);

  // It arrives selected, and the arrow keys move the selection.
  await page.keyboard.press("Shift+ArrowRight");

  await expect.poll(async () => (await elements(app)).map((e) => Math.round(e.x))).toEqual(
    before.map((e) => Math.round(e.x + 5)),
  );
  // And it can be deleted.
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await elements(app)).length).toBe(0);
});

test("one undo takes an inserted shape out again", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("phone frame");
  await insertButton(page, "phone frame (Wireframe)").click();
  await expect.poll(async () => (await elements(app)).length).toBeGreaterThan(1);

  await page.keyboard.press("ControlOrMeta+z");

  await expect.poll(async () => (await elements(app)).length).toBe(0);
});

test("the same shape can be inserted twice, side by side and independent", async ({ page, app }) => {
  await openApp(page, app);
  await openIcons(page);
  await searchBox(page).fill("load balancer");
  const button = insertButton(page, "load balancer (System design)");

  await button.click();
  await expect.poll(async () => (await elements(app)).length).toBeGreaterThan(1);
  const one = await elements(app);
  await button.click();
  await expect.poll(async () => (await elements(app)).length).toBe(one.length * 2);

  const all = await elements(app);
  expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
  const [first, second] = [all.slice(0, one.length), all.slice(one.length)];
  expect(second[0].groupIds.at(-1)).not.toBe(first[0].groupIds.at(-1));
  expect(second[0].x - first[0].x).toBeGreaterThan(10);
  expect(second[0].y - first[0].y).toBeGreaterThan(10);
  // Anything attached within the copy is attached to the copy, not to the original.
  const own = new Set(second.map((e) => e.id));
  const links = second.flatMap((e) =>
    [e.containerId, e.startBinding?.elementId, e.endBinding?.elementId, ...(e.boundElements ?? []).map((b: any) => b.id)]
      .filter(Boolean),
  );
  expect(links.length).toBeGreaterThan(0);
  expect(links.filter((id) => !own.has(id))).toEqual([]);
});
