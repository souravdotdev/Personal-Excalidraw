import { CaptureUpdateAction, exportToSvg, getCommonBounds, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { readShape } from "./api";
import { freeSpot } from "./placement";

/** A shape as the editor's elements, brought up to date from the library's format. */
async function readElements(id: string) {
  const { elements } = await readShape(id);
  return restoreElements(elements as ExcalidrawElement[], null);
}

/**
 * A copy of a shape with ids of its own, so it can be added to a drawing any
 * number of times, and grouped so that it moves as one.
 */
export async function loadShape(id: string): Promise<{ elements: ExcalidrawElement[]; groupId?: string }> {
  const source = await readElements(id);

  const ids = new Map(source.map((element) => [element.id, crypto.randomUUID()]));
  const groupIds = new Map<string, string>();
  const groupId = (old: string) => groupIds.get(old) ?? groupIds.set(old, crypto.randomUUID()).get(old)!;
  // Libraries mostly come grouped already.
  const grouped = source[0].groupIds.some((group) => source.every((element) => element.groupIds.includes(group)));
  const wrapper = !grouped && source.length > 1 ? crypto.randomUUID() : undefined;

  const bound = <T extends { elementId: string }>(binding: T | null) => {
    const elementId = binding && ids.get(binding.elementId);
    return elementId ? { ...binding!, elementId } : null;
  };

  const elements = source.map((element) => {
    const copy = {
      ...element,
      id: ids.get(element.id)!,
      // Its place in the stacking order is decided by the drawing it joins.
      index: null,
      frameId: null,
      groupIds: [...element.groupIds.map(groupId), ...(wrapper ? [wrapper] : [])],
      boundElements:
        element.boundElements?.flatMap((other) => {
          const id = ids.get(other.id);
          return id ? [{ ...other, id }] : [];
        }) ?? null,
      ...("containerId" in element && { containerId: (element.containerId && ids.get(element.containerId)) || null }),
      ...("startBinding" in element && {
        startBinding: bound(element.startBinding),
        endBinding: bound(element.endBinding),
      }),
    };
    return copy as ExcalidrawElement;
  });

  return { elements, groupId: elements.length > 1 ? elements[0].groupIds.at(-1) : undefined };
}

/** Adds the shape in the middle of what is on screen, selected, as one undo step. */
export async function insertShape(api: ExcalidrawImperativeAPI, id: string) {
  const { elements, groupId } = await loadShape(id);

  const [left, top, right, bottom] = getCommonBounds(elements);
  const { x, y } = freeSpot(api);
  const dx = x - (left + right) / 2;
  const dy = y - (top + bottom) / 2;
  const placed = elements.map((element) => ({ ...element, x: element.x + dx, y: element.y + dy }));

  api.setActiveTool({ type: "selection" });
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...placed],
    appState: {
      selectedElementIds: Object.fromEntries(placed.map((element) => [element.id, true as const])),
      selectedGroupIds: groupId ? { [groupId]: true } : {},
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

const thumbnails = new Map<string, Promise<string>>();

/** A picture of the shape for the sidebar, as a data URL. */
export function shapeThumbnail(id: string): Promise<string> {
  let thumbnail = thumbnails.get(id);
  if (!thumbnail) {
    thumbnail = readElements(id).then(async (elements) => {
      const svg = await exportToSvg({
        elements: elements.filter((element) => !element.isDeleted) as Parameters<typeof exportToSvg>[0]["elements"],
        appState: { exportBackground: false },
        files: null,
        // Too small to read anyway, and it saves loading the fonts for every tile.
        skipInliningFonts: true,
      });
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    });
    thumbnails.set(id, thumbnail);
    thumbnail.catch(() => thumbnails.delete(id));
  }
  return thumbnail;
}
