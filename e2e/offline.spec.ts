/**
 * The `context` fixture fails any test in which the browser reaches outside
 * localhost or violates the content security policy. These tests exercise the
 * parts of the editor most likely to.
 */
import { readFile } from "node:fs/promises";
import { drawRectangle, openApp, saveStatus } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";

/** One text element in each of the editor's fonts, plus Chinese. */
function textInEveryFont() {
  const fontFamilies = [1, 2, 3, 5, 6, 7, 8, 9];
  const texts = [...fontFamilies.map((fontFamily) => ({ fontFamily, text: "Hello" })), { fontFamily: 5, text: "你好" }];
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: texts.map(({ fontFamily, text }, i) => ({
      id: `text-${i}`,
      type: "text",
      x: 300,
      y: 120 + i * 50,
      width: 100,
      height: 25,
      fontSize: 20,
      fontFamily,
      text,
      originalText: text,
    })),
    appState: {},
    files: {},
  });
}

test("every font is served by the app", async ({ page, app }) => {
  await app.write(DEFAULT_DRAWING, textInEveryFont());
  const fonts = new Set<string>();
  page.on("response", (response) => {
    const match = new URL(response.url()).pathname.match(/^\/fonts\/([^/]+)\//);
    if (match && response.ok()) fonts.add(match[1]);
  });

  await openApp(page, app);

  await expect
    .poll(() => [...fonts].sort())
    .toEqual(expect.arrayContaining(["Cascadia", "ComicShanns", "Excalifont", "Liberation", "Lilita", "Nunito", "Virgil", "Xiaolai"]));
});

for (const format of ["PNG", "SVG"]) {
  test(`drawing and exporting to ${format} need nothing from outside`, async ({ page, app }) => {
    // Without the native save dialog, which a test can't operate, the editor downloads the file.
    await page.addInitScript(() => {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
      delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
    });
    await app.write(DEFAULT_DRAWING, textInEveryFont());
    await openApp(page, app);
    await drawRectangle(page, 700, 300);
    await expect(saveStatus(page)).toHaveText("Saved");

    // Deselect, so the whole drawing is exported.
    await page.mouse.click(1100, 600);
    await page.keyboard.press("ControlOrMeta+Shift+E");
    await expect(page.getByRole("checkbox", { name: "Only selected" })).toHaveCount(0);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: `Export to ${format}` }).click();

    const file = await readFile(await (await download).path());
    expect(file.length).toBeGreaterThan(1000);
    // An exported SVG carries its fonts, so it looks right anywhere.
    if (format === "SVG") expect(file.toString()).toContain("data:font/woff2;base64,");
  });
}

test("a large image is scaled down when added", async ({ page, app }) => {
  await openApp(page, app);

  const dataTransfer = await page.evaluateHandle(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 3000, height: 2000 });
    canvas.getContext("2d")!.fillRect(100, 100, 2000, 1000);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], "big.png", { type: "image/png" }));
    return transfer;
  });
  await page.dispatchEvent("canvas.excalidraw__canvas.interactive", "drop", {
    dataTransfer,
    clientX: 500,
    clientY: 400,
  });

  await expect.poll(async () => Object.keys((await app.drawing())?.files ?? {}).length).toBe(1);
  const [{ dataURL }] = Object.values((await app.drawing())!.files);
  // Width and height sit at fixed offsets in a PNG's header.
  const png = Buffer.from(dataURL.split(",")[1], "base64");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1440, 960]);
});

// Uses its own context: this one is meant to violate the policy.
test("the browser refuses to load anything external", async ({ browser, app }) => {
  const context = await browser.newContext();
  const reached: string[] = [];
  await context.route(/example\.com/, (route) => {
    reached.push(route.request().url());
    return route.fulfill({ body: "", headers: { "Access-Control-Allow-Origin": "*" } });
  });
  const page = await context.newPage();
  await openApp(page, app);

  const blocked = await page.evaluate(async () => {
    const directives = new Set<string>();
    document.addEventListener("securitypolicyviolation", (event) => directives.add(event.effectiveDirective));
    const add = (tag: string, props: object) => document.body.append(Object.assign(document.createElement(tag), props));

    await fetch("https://example.com/data").catch(() => {});
    add("img", { src: "https://example.com/image.png" });
    add("script", { src: "https://example.com/script.js" });
    add("link", { rel: "stylesheet", href: "https://example.com/style.css" });
    add("iframe", { src: "https://example.com/frame" });
    await new FontFace("outside", "url(https://example.com/font.woff2)").load().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 500));
    return [...directives].sort();
  });

  expect(blocked).toEqual(["connect-src", "font-src", "frame-src", "img-src", "script-src-elem", "style-src-elem"]);
  expect(reached).toEqual([]);
  await context.close();
});
