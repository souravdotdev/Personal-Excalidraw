// Claude looks at a drawing: the real editor in the open tab renders it.
import type { Page } from "@playwright/test";
import { drawingWith } from "./api";
import { expectOpen, openApp } from "./editor";
import { expect, test } from "./fixtures";
import { callTool, connectOverHttp, pictureOf, resultOf } from "./mcp";

const BOXES = [
  { id: "a", type: "rectangle", x: 100, y: 100, width: 160, height: 80, label: "Web", backgroundColor: "#a5d8ff", fillStyle: "solid" },
  { id: "b", type: "ellipse", x: 600, y: 100, width: 160, height: 80, label: "DB" },
  { type: "arrow", start: { id: "a" }, end: { id: "b" } },
];

/** How many pixels of the picture are neither white nor see-through, counted in a page. */
async function inkIn(page: Page, bytes: Buffer) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0 && (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200)) ink++;
    return ink;
  }, bytes.toString("base64"));
}

test("Claude gets a picture of what it drew", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  await resultOf(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

  const picture = await pictureOf(claude, "screenshot_drawing", { path: "Sketch.excalidraw" });

  expect(picture.mimeType).toBe("image/png");
  expect(picture.isPng).toBe(true);
  // Both shapes and the gap between them, so wider than the gap alone and not huge.
  expect(picture.width).toBeGreaterThan(660);
  expect(picture.width).toBeLessThan(1700);
  expect(await inkIn(await page.context().newPage(), picture.bytes)).toBeGreaterThan(1000);
});

test("Claude can look at just some of the elements, with their labels", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  await resultOf(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });
  const whole = await pictureOf(claude, "screenshot_drawing", { path: "Sketch.excalidraw" });

  const part = await pictureOf(claude, "screenshot_drawing", { path: "Sketch.excalidraw", elementIds: ["a"] });

  expect(part.width).toBeLessThan(whole.width / 2);
  expect(part.width).toBeGreaterThan(160);
  expect(await inkIn(await page.context().newPage(), part.bytes)).toBeGreaterThan(500);
});

test("a drawing that is not the open one can be looked at too, without opening it", async ({ page, app }) => {
  await app.write("Other.excalidraw", drawingWith("only"));
  await app.write("Zebra.excalidraw", drawingWith("z"));
  await openApp(page, app);
  await expectOpen(page, "Other.excalidraw");
  const claude = await connectOverHttp(app);

  const picture = await pictureOf(claude, "screenshot_drawing", { path: "Zebra.excalidraw" });

  expect(picture.isPng).toBe(true);
  await expectOpen(page, "Other.excalidraw");
});

test("the picture shows changes the user has made that aren't saved yet", async ({ page, app }) => {
  await openApp(page, app);
  const claude = await connectOverHttp(app);
  await page.keyboard.press("r");
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(840, 400, { steps: 5 });
  await page.mouse.up();

  const picture = await pictureOf(claude, "screenshot_drawing", { path: "Untitled.excalidraw" });

  expect(picture.width).toBeGreaterThan(200);
  expect(picture.width).toBeLessThan(300);
});

const FAILURES = {
  "that doesn't exist": [{ path: "Missing.excalidraw" }, "No drawing at Missing.excalidraw"],
  "of elements that aren't there": [{ path: "Sketch.excalidraw", elementIds: ["a", "ghost"] }, '"ghost"'],
  "of an empty drawing": [{ path: "Empty.excalidraw" }, "nothing to show"],
};

for (const [what, [args, message]] of Object.entries(FAILURES)) {
  test(`a screenshot ${what} says why it can't be taken`, async ({ page, app }) => {
    await app.write("Empty.excalidraw", JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} }));
    await openApp(page, app);
    const claude = await connectOverHttp(app);
    await resultOf(claude, "create_drawing", { path: "Sketch.excalidraw", elements: BOXES });

    const result = await callTool(claude, "screenshot_drawing", args as Record<string, unknown>);

    expect(result.isError).toBe(true);
    expect(result.text).toContain(message as string);
  });
}

test("with no tab open, a screenshot asks for the app to be opened", async ({ app }) => {
  await app.write("Sketch.excalidraw", drawingWith("a"));
  const claude = await connectOverHttp(app);

  const result = await callTool(claude, "screenshot_drawing", { path: "Sketch.excalidraw" });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("Ask the user to open the app");
});
