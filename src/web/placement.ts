import { getCommonBounds, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/** How far to shift something that would otherwise sit on top of what's there. */
const STEP = 24;

const centreOf = (elements: ExcalidrawElement[]) => {
  const [left, top, right, bottom] = getCommonBounds(elements);
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
};

/**
 * Where to centre something being inserted: the middle of what is on screen,
 * stepped down and right past anything already centred there.
 */
export function freeSpot(api: ExcalidrawImperativeAPI): { x: number; y: number } {
  const appState = api.getAppState();
  let { x, y } = viewportCoordsToSceneCoords(
    { clientX: appState.offsetLeft + appState.width / 2, clientY: appState.offsetTop + appState.height / 2 },
    appState,
  );

  // Every element on its own, and every group as a whole.
  const groups = new Map<string, ExcalidrawElement[]>();
  const elements = api.getSceneElements();
  for (const element of elements) {
    const group = element.groupIds.at(-1);
    if (group) groups.set(group, [...(groups.get(group) ?? []), element]);
  }
  const centres = [...elements.map((element) => [element]), ...groups.values()].map(centreOf);

  while (centres.some((centre) => Math.abs(centre.x - x) < 1 && Math.abs(centre.y - y) < 1)) {
    x += STEP;
    y += STEP;
  }
  return { x, y };
}
