// Claude changes a drawing that exists, through the app's MCP endpoint and a real tab.
import { openApp, expectOpen, focusEditor } from "./editor";
import { expect, test } from "./fixtures";
import { connectOverHttp, resultOf } from "./mcp";
import { ARCHITECTURE } from "./seed";

const live = (elements: any[]) => elements.filter((element) => !element.isDeleted);
const byId = (elements: any[], id: string) => elements.find((element) => element.id === id);

test("Claude adds a shape and an arrow from an existing shape; one Cmd+Z takes both back", async ({ page, app }) => {
  await app.write("Arch.excalidraw", ARCHITECTURE);
  await openApp(page, app);
  await expectOpen(page, "Arch.excalidraw");
  const claude = await connectOverHttp(app);

  const edited = await resultOf(claude, "edit_drawing", {
    path: "Arch.excalidraw",
    add: [
      { id: "cache", type: "rectangle", x: 100, y: 250, width: 160, height: 80, label: "Cache" },
      { type: "arrow", start: { id: "web" }, end: { id: "cache" } },
    ],
  });

  expect(edited.added).toHaveLength(2);
  await expect.poll(async () => live((await app.drawing("Arch.excalidraw"))!.elements).length).toBe(10);
  const saved = live((await app.drawing("Arch.excalidraw"))!.elements);
  const arrow = saved.find((element) => element.id === edited.added[1]);
  expect(arrow.startBinding.elementId).toBe("web");
  expect(arrow.endBinding.elementId).toBe("cache");
  expect(byId(saved, "web").boundElements).toContainEqual({ type: "arrow", id: arrow.id });
  expect(byId(saved, "cache").boundElements).toContainEqual({ type: "arrow", id: arrow.id });

  await focusEditor(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => live((await app.drawing("Arch.excalidraw"))!.elements).length).toBe(8);
  expect(byId(live((await app.drawing("Arch.excalidraw"))!.elements), "web").boundElements).not.toContainEqual({
    type: "arrow",
    id: arrow.id,
  });
});
