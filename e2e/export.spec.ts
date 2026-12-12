// Exporting a drawing to SVG and PNG files beside it, only when asked.
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { drawingWith, FROM_APP } from "./api";
import { chooseAction, drawRectangle, drop, entry, expectOpen, openApp, openDrawing, sidebar } from "./editor";
import { DEFAULT_DRAWING, expect, test, type App } from "./fixtures";

const exportDialog = (page: Page) => page.getByRole("dialog", { name: "Export to folder" });

/** Opens the export dialog from the editor's menu. */
async function exportFromEditor(page: Page) {
  await page.getByTestId("main-menu-trigger").click();
  await page.getByTestId("export-to-folder").click();
  await expect(exportDialog(page)).toBeVisible();
}

/** Everything in a folder of the drawings folder, hidden app data aside. */
const filesIn = async (app: App, folder = "") =>
  (await readdir(join(app.dir, folder))).filter((name) => !name.startsWith(".")).sort();

const isPng = (bytes: Buffer) => bytes.subarray(1, 4).toString() === "PNG";

test("Export writes the chosen formats beside the drawing, and nothing is written before", async ({ page, app }) => {
  await app.write("Work/Plan.excalidraw", drawingWith("box"));
  await openApp(page, app);
  await openDrawing(page, "Work/Plan.excalidraw");

  await exportFromEditor(page);
  const dialog = exportDialog(page);
  // The defaults.
  await expect(dialog.getByRole("checkbox", { name: "SVG" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "PNG" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Embed the drawing" })).toBeChecked();
  await expect(dialog.getByRole("combobox", { name: "PNG scale" })).toHaveValue("2");
  expect(await filesIn(app, "Work")).toEqual(["Plan.excalidraw"]);

  await dialog.getByRole("button", { name: "Export", exact: true }).click();

  const report = dialog.getByRole("status");
  await expect(report).toContainText("Plan.excalidraw.svg");
  await expect(report).toContainText("Plan.excalidraw.png");
  await expect(report).toContainText(/\d+(\.\d+)? (B|KB|MB)/);
  expect(await filesIn(app, "Work")).toEqual(["Plan.excalidraw", "Plan.excalidraw.png", "Plan.excalidraw.svg"]);
  expect(await readFile(join(app.dir, "Work/Plan.excalidraw.svg"), "utf8")).toMatch(/^<svg/);
  expect(isPng(await readFile(join(app.dir, "Work/Plan.excalidraw.png")))).toBe(true);
  // The tree shows only drawings.
  await expectOpen(page, "Work/Plan.excalidraw");
});

test("replacing an earlier export asks first", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  await app.write("Plan.excalidraw.svg", "earlier");
  await openApp(page, app);
  const dialog = exportDialog(page);

  await exportFromEditor(page);
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await expect(dialog).toContainText("Plan.excalidraw.svg already exists");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect(dialog.getByRole("button", { name: "Replace" })).toBeHidden();
  expect(await readFile(join(app.dir, "Plan.excalidraw.svg"), "utf8")).toBe("earlier");
  expect(await filesIn(app)).toEqual(["Plan.excalidraw", "Plan.excalidraw.svg"]);

  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await dialog.getByRole("button", { name: "Replace" }).click();

  await expect(dialog.getByRole("status")).toContainText("Plan.excalidraw.png");
  expect(await readFile(join(app.dir, "Plan.excalidraw.svg"), "utf8")).toMatch(/^<svg/);
  expect(await filesIn(app)).toEqual(["Plan.excalidraw", "Plan.excalidraw.png", "Plan.excalidraw.svg"]);
});

test("a failed export leaves existing files as they were and says why", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  await app.write("Plan.excalidraw.svg", "earlier");
  // A folder where the PNG would go can't be replaced.
  await app.write("Plan.excalidraw.png/keep.txt", "mine");
  await openApp(page, app);
  const dialog = exportDialog(page);

  await exportFromEditor(page);
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await dialog.getByRole("button", { name: "Replace" }).click();

  await expect(dialog.getByRole("alert")).toContainText("Plan.excalidraw.png");
  await expect(dialog.getByRole("alert")).toContainText("nothing was exported");
  await expect(dialog.getByRole("status")).toBeHidden();
  expect(await readFile(join(app.dir, "Plan.excalidraw.svg"), "utf8")).toBe("earlier");
  expect(await readFile(join(app.dir, "Plan.excalidraw.png/keep.txt"), "utf8")).toBe("mine");
  // Nothing half written is left behind either.
  expect(await readdir(join(app.dir, ".excalidraw-app/tmp")).catch(() => [])).toEqual([]);
  expect(await filesIn(app)).toEqual(["Plan.excalidraw", "Plan.excalidraw.png", "Plan.excalidraw.svg"]);
});

test("the open drawing is saved first, and an embedded export dropped back in opens as a drawing", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  await openApp(page, app);
  await drawRectangle(page);

  // Well inside the time autosave would take by itself.
  await exportFromEditor(page);
  await exportDialog(page).getByRole("button", { name: "Export", exact: true }).click();
  await expect(exportDialog(page).getByRole("status")).toContainText("Plan.excalidraw.png");
  await exportDialog(page).getByRole("button", { name: "Close" }).click();
  const png = await readFile(join(app.dir, "Plan.excalidraw.png"));
  const svg = await readFile(join(app.dir, "Plan.excalidraw.svg"));

  await drop(page, [{ name: "Plan.excalidraw.png", content: png, type: "image/png" }]);
  await expectOpen(page, "Plan 2.excalidraw");
  await drop(page, [{ name: "Plan.excalidraw.svg", content: svg, type: "image/svg+xml" }]);
  await expectOpen(page, "Plan 3.excalidraw");

  for (const path of ["Plan 2.excalidraw", "Plan 3.excalidraw"]) {
    expect((await app.drawing(path))!.elements.map((e) => e.type)).toEqual(["rectangle", "rectangle"]);
  }
});

test("without the drawing embedded, an export is only a picture", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  await openApp(page, app);

  await exportFromEditor(page);
  await exportDialog(page).getByRole("checkbox", { name: "Embed the drawing" }).uncheck();
  await exportDialog(page).getByRole("button", { name: "Export", exact: true }).click();
  await expect(exportDialog(page).getByRole("status")).toContainText("Plan.excalidraw.png");

  expect(await readFile(join(app.dir, "Plan.excalidraw.svg"), "utf8")).not.toContain("excalidraw+json");
  expect((await readFile(join(app.dir, "Plan.excalidraw.png"))).includes("excalidraw")).toBe(false);
});

test("renaming, moving or trashing a drawing leaves its exports where they are", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  await app.write("Archive/Old.excalidraw", drawingWith("old"));
  await openApp(page, app);
  await openDrawing(page, "Plan.excalidraw");
  await exportFromEditor(page);
  await exportDialog(page).getByRole("button", { name: "Export", exact: true }).click();
  await expect(exportDialog(page).getByRole("status")).toContainText("Plan.excalidraw.png");
  await exportDialog(page).getByRole("button", { name: "Close" }).click();
  const svg = await readFile(join(app.dir, "Plan.excalidraw.svg"));
  const exports = ["Plan.excalidraw.png", "Plan.excalidraw.svg"];

  await chooseAction(page, "Plan.excalidraw", "Rename");
  await sidebar(page).getByRole("textbox", { name: "Name" }).fill("Design");
  await sidebar(page).getByRole("button", { name: "Rename" }).click();
  await expectOpen(page, "Design.excalidraw");
  expect(await filesIn(app)).toEqual(["Archive", "Design.excalidraw", ...exports]);

  await chooseAction(page, "Design.excalidraw", "Move");
  await sidebar(page).getByRole("combobox", { name: "Move to" }).selectOption("Archive");
  await sidebar(page).getByRole("button", { name: "Move" }).click();
  await expectOpen(page, "Archive/Design.excalidraw");
  expect(await filesIn(app)).toEqual(["Archive", ...exports]);

  await chooseAction(page, "Archive/Design.excalidraw", "Move to trash");
  await expect(entry(page, "Archive/Design.excalidraw")).toBeHidden();
  expect(await filesIn(app)).toEqual(["Archive", ...exports]);
  expect(await filesIn(app, "Archive")).toEqual(["Old.excalidraw"]);
  expect(await readFile(join(app.dir, "Plan.excalidraw.svg"))).toEqual(svg);
});

test("the PNG is drawn at the chosen scale", async ({ page, app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  await openApp(page, app);
  const dialog = exportDialog(page);
  /** The PNG's width in pixels, from its header. */
  const width = async () => (await readFile(join(app.dir, "Plan.excalidraw.png"))).readUInt32BE(16);

  await exportFromEditor(page);
  await dialog.getByRole("checkbox", { name: "SVG" }).uncheck();
  await dialog.getByRole("combobox", { name: "PNG scale" }).selectOption("1");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Plan.excalidraw.png");
  const once = await width();

  await dialog.getByRole("combobox", { name: "PNG scale" }).selectOption("3");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await dialog.getByRole("button", { name: "Replace" }).click();
  await expect(dialog.getByRole("status")).toContainText("Plan.excalidraw.png");

  expect(await width()).toBe(once * 3);
});

test("only the app itself can export", async ({ app }) => {
  await app.write("Plan.excalidraw", drawingWith("box"));
  const url = `${app.url}/api/export?path=Plan.excalidraw`;
  const body = JSON.stringify({ replace: true, files: [{ format: "svg", base64: btoa("<svg/>") }] });

  expect((await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body })).status).toBe(403);
  expect((await fetch(url)).status).toBe(403);
  expect(await filesIn(app)).toEqual(["Plan.excalidraw"]);

  const sent = await fetch(url, { method: "POST", headers: { ...FROM_APP, "Content-Type": "application/json" }, body });
  expect(sent.status).toBe(200);
  expect(await readFile(join(app.dir, "Plan.excalidraw.svg"), "utf8")).toBe("<svg/>");
  // Only beside a drawing.
  const elsewhere = `${app.url}/api/export?path=${encodeURIComponent("../Plan.excalidraw")}`;
  expect((await fetch(elsewhere, { method: "POST", headers: { ...FROM_APP, "Content-Type": "application/json" }, body })).status).toBe(400);
  const missing = `${app.url}/api/export?path=Gone.excalidraw`;
  expect((await fetch(missing, { method: "POST", headers: { ...FROM_APP, "Content-Type": "application/json" }, body })).status).toBe(404);
  expect(await filesIn(app)).toEqual(["Plan.excalidraw", "Plan.excalidraw.svg"]);
});

test("a drawing that isn't open can be exported from its menu in the sidebar, in one format", async ({ page, app }) => {
  await app.write("Work/Plan.excalidraw", drawingWith("box"));
  await app.write(DEFAULT_DRAWING, drawingWith("other"));
  await openApp(page, app);
  await expectOpen(page, DEFAULT_DRAWING);

  await chooseAction(page, "Work/Plan.excalidraw", "Export to folder");
  const dialog = exportDialog(page);
  await dialog.getByRole("checkbox", { name: "PNG" }).uncheck();
  await dialog.getByRole("button", { name: "Export", exact: true }).click();

  await expect(dialog.getByRole("status")).toContainText("Plan.excalidraw.svg");
  expect(await filesIn(app, "Work")).toEqual(["Plan.excalidraw", "Plan.excalidraw.svg"]);
  await expect(entry(page, "Work/Plan.excalidraw.svg")).toBeHidden();
  await expectOpen(page, DEFAULT_DRAWING);
  expect(await filesIn(app)).toEqual([DEFAULT_DRAWING, "Work"]);
});

test.describe("when writing one of the files fails", () => {
  // As if the disk refused the PNG after the SVG was already in place.
  test.use({ appEnv: { SIMULATE_EXPORT_FAILURE: "png" } });

  test("an export writes all of its files or none", async ({ app }) => {
    await app.write("Plan.excalidraw", drawingWith("box"));
    await app.write("Plan.excalidraw.svg", "earlier svg");
    const files = [
      { format: "svg", base64: btoa("<svg/>") },
      { format: "png", base64: btoa("png") },
    ];
    const post = (replace: boolean) =>
      fetch(`${app.url}/api/export?path=Plan.excalidraw`, {
        method: "POST",
        headers: { ...FROM_APP, "Content-Type": "application/json" },
        body: JSON.stringify({ replace, files }),
      });

    expect((await post(true)).ok).toBe(false);
    expect(await readFile(join(app.dir, "Plan.excalidraw.svg"), "utf8")).toBe("earlier svg");
    expect(await filesIn(app)).toEqual(["Plan.excalidraw", "Plan.excalidraw.svg"]);

    await rm(join(app.dir, "Plan.excalidraw.svg"));
    expect((await post(false)).ok).toBe(false);
    expect(await filesIn(app)).toEqual(["Plan.excalidraw"]);
    expect(await readdir(join(app.dir, ".excalidraw-app/tmp")).catch(() => [])).toEqual([]);
  });
});
