import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { iconUrl, keepIcon, readIcon } from "./api";

/** Size of an inserted icon. Wide wordmarks are limited by width instead. */
const HEIGHT = 80;
const MAX_WIDTH = 240;
/** How far to shift an icon that would otherwise sit on top of another element. */
const STEP = 24;

/** An icon as the editor stores images: a file embedded in the drawing, plus the size to show it at. */
export async function loadIcon(id: string): Promise<{ file: BinaryFileData; width: number; height: number }> {
  // Before it is used, so that every icon in a drawing can be found again offline.
  await keepIcon(id);
  const svg = new TextEncoder().encode(await readIcon(id));
  const dataURL = `data:image/svg+xml;base64,${btoa(Array.from(svg, (byte) => String.fromCharCode(byte)).join(""))}`;
  // Named after its content, so the same icon is stored once however often it is used.
  const digest = await crypto.subtle.digest("SHA-1", svg);
  const fileId = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

  const image = new Image();
  image.src = iconUrl(id);
  await image.decode();
  const aspect = image.naturalWidth / image.naturalHeight;
  const width = Math.min(HEIGHT * aspect, MAX_WIDTH);

  return {
    file: {
      id: fileId as BinaryFileData["id"],
      mimeType: "image/svg+xml",
      dataURL: dataURL as DataURL,
      created: Date.now(),
    },
    width,
    height: width / aspect,
  };
}

/** Adds the icon in the middle of what is on screen, selected, as one undo step. */
export async function insertIcon(api: ExcalidrawImperativeAPI, id: string) {
  const { file, width, height } = await loadIcon(id);

  const appState = api.getAppState();
  const centre = viewportCoordsToSceneCoords(
    { clientX: appState.offsetLeft + appState.width / 2, clientY: appState.offsetTop + appState.height / 2 },
    appState,
  );
  const elements = api.getSceneElementsIncludingDeleted();
  // Step down and right past anything already centred there.
  let { x, y } = centre;
  const taken = () =>
    elements.some(
      (e) => !e.isDeleted && Math.abs(e.x + e.width / 2 - x) < 1 && Math.abs(e.y + e.height / 2 - y) < 1,
    );
  while (taken()) {
    x += STEP;
    y += STEP;
  }

  const [element] = convertToExcalidrawElements([
    { type: "image", fileId: file.id, status: "saved", x: x - width / 2, y: y - height / 2, width, height },
  ]);
  api.setActiveTool({ type: "selection" });
  api.updateScene({
    elements: [...elements, element],
    appState: { selectedElementIds: { [element.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  // After the element: the other way round shows a grey placeholder for a moment.
  api.addFiles([file]);
}
