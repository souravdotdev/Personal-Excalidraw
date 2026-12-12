import { drawRectangle } from "./editor";
import { DEFAULT_DRAWING, expect, test } from "./fixtures";
import { SEEDED_DRAWING } from "./seed";

const DAMAGED = {
  "a file cut off halfway": SEEDED_DRAWING.slice(0, SEEDED_DRAWING.length / 2),
  "an empty file": "",
  "JSON that isn't a drawing": '{"name":"package"}',
  "a drawing with a mangled element": '{"type":"excalidraw","elements":[{"x":1}]}',
};

for (const [what, content] of Object.entries(DAMAGED)) {
  test(`${what} shows an error and is never overwritten`, async ({ page, app }) => {
    await app.write(DEFAULT_DRAWING, content);
    const stamp = await app.fileStamp();

    await page.goto(app.url);
    await expect(page.getByRole("alert")).toContainText(`Couldn't open ${DEFAULT_DRAWING}`);
    await expect(page.getByRole("alert")).toContainText("damaged");

    // Trying to draw anyway must not write anything.
    await drawRectangle(page);
    await page.waitForTimeout(1500);
    expect(await app.fileStamp()).toBe(stamp);
    expect(await app.read()).toBe(content);
  });
}
