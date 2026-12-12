// The quick switcher: Cmd+P, or the sidebar's search button, to open a drawing by name or by what is in it.
import type { Page } from "@playwright/test";
import { drawingSaying, drawingWith } from "./api";
import { drawRectangle, expectOpen, focusEditor, openApp, saveStatus, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";

const switcher = (page: Page) => page.getByRole("dialog", { name: "Quick switcher" });
const input = (page: Page) => switcher(page).getByRole("combobox", { name: "Find a drawing" });
const results = (page: Page) => switcher(page).getByRole("option");

test("Cmd+P opens the switcher, and Enter opens the drawing found", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Work/Kubernetes.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await page.keyboard.press("ControlOrMeta+P");
  await expect(switcher(page)).toBeVisible();
  await expect(input(page)).toBeFocused();
  await input(page).fill("kubernets");
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText("Kubernetes");
  await expect(results(page).first()).toContainText("Work");
  await input(page).press("Enter");

  await expect(switcher(page)).toBeHidden();
  await expectOpen(page, "Work/Kubernetes.excalidraw");
});

test("the sidebar's search button opens the same switcher, and clicking a result opens it", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Pipeline.excalidraw", drawingSaying("Events go through Kafka"));
  await openApp(page, app);

  await sidebar(page).getByRole("button", { name: "Search drawings" }).click();
  await input(page).fill("kafka");
  await expect(results(page).first()).toContainText("Events go through Kafka");
  await results(page).first().click();

  await expectOpen(page, "Pipeline.excalidraw");
});

test("arrow keys choose a result; Escape closes without changing anything", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  for (const name of ["Alpha", "Beta", "Gamma"]) await app.write(`${name}.excalidraw`, drawingWith(name));
  await openApp(page, app);

  await page.keyboard.press("ControlOrMeta+P");
  await input(page).fill("a");
  await expect(results(page)).toHaveText([/Alpha/, /Beta/, /Gamma/]);
  await expect(results(page).nth(0)).toHaveAttribute("aria-selected", "true");
  await input(page).press("ArrowDown");
  await input(page).press("ArrowDown");
  await input(page).press("ArrowUp");
  await expect(results(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await input(page).press("Escape");

  await expect(switcher(page)).toBeHidden();
  await expectOpen(page, DEFAULT_DRAWING);

  await page.keyboard.press("ControlOrMeta+P");
  await input(page).fill("a");
  await expect(results(page)).toHaveCount(3);
  await input(page).press("ArrowDown");
  await input(page).press("Enter");
  await expectOpen(page, "Beta.excalidraw");
});

test("a search that finds nothing says so", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);

  await page.keyboard.press("ControlOrMeta+P");
  await input(page).fill("zebra crossing");

  await expect(switcher(page).getByRole("status")).toHaveText('No drawings match "zebra crossing".');
  await expect(results(page)).toHaveCount(0);
});

test("Cmd+P doesn't print, and typing in the switcher never touches the drawing", async ({ page, app }) => {
  await page.addInitScript(() => {
    (window as any).printed = 0;
    window.print = () => void (window as any).printed++;
    // How often Cmd+P was left for the browser to handle.
    (window as any).unhandled = 0;
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key.toLowerCase() === "p" && (event.metaKey || event.ctrlKey)) {
          setTimeout(() => !event.defaultPrevented && (window as any).unhandled++);
        }
      },
      true,
    );
  });
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await openApp(page, app);
  await drawRectangle(page);
  await expect(saveStatus(page)).toHaveText("Saved");
  // The rectangle is still selected after drawing it.
  const before = await app.read();

  await page.keyboard.press("ControlOrMeta+P");
  await input(page).pressSequentially("rectangle");
  for (const key of ["Backspace", "Delete", "ControlOrMeta+A", "Backspace", "ControlOrMeta+D", "ControlOrMeta+P"]) {
    await input(page).press(key);
  }
  await input(page).press("Escape");
  await expect(switcher(page)).toBeHidden();
  expect(await app.read()).toBe(before);
  // An edit of our own: once it is saved, so is anything the keys did to the
  // drawing. Neither deleted nor duplicated, the two rectangles are now three.
  await focusEditor(page);
  await drawRectangle(page, 640, 500);
  await expect.poll(async () => (await app.drawing())?.elements.filter((e) => !e.isDeleted).length).toBe(3);
  expect(await page.evaluate(() => [(window as any).printed, (window as any).unhandled])).toEqual([0, 0]);
});

test("opening a result saves the open drawing first", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(page, app);

  await drawRectangle(page);
  // At once, before autosave would have run.
  await page.keyboard.press("ControlOrMeta+P");
  await input(page).fill("other");
  await expect(results(page)).toHaveCount(1);
  await input(page).press("Enter");

  await expectOpen(page, "Other.excalidraw");
  expect((await app.drawing())!.elements).toHaveLength(2);
});

test("a view-only tab can still use the switcher to look at another drawing", async ({ page: first, app }) => {
  await app.write(DEFAULT_DRAWING, drawingWith("a"));
  await app.write("Other.excalidraw", drawingWith("b"));
  await openApp(first, app);
  const second = await first.context().newPage();
  await openApp(second, app);
  await expect(first.getByText("this one is view-only")).toBeVisible();

  await first.bringToFront();
  await first.keyboard.press("ControlOrMeta+P");
  await input(first).fill("other");
  await expect(results(first)).toHaveCount(1);
  await input(first).press("Enter");

  await expectOpen(first, "Other.excalidraw");
  await expect(first.getByText("this one is view-only")).toBeVisible();
});
