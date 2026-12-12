import { CaptureUpdateAction, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { keepIcon, readIcon } from "./api";
import { freeSpot } from "./placement";

/** Size of an inserted icon. Wide wordmarks are limited by width instead. */
const HEIGHT = 80;
const MAX_WIDTH = 240;

/** An icon as the editor stores images: a file embedded in the drawing, plus the size to show it at. */
export async function loadIcon(id: string): Promise<{ file: BinaryFileData; width: number; height: number }> {
  // Before it is used, so that every icon in a drawing can be found again offline.
  await keepIcon(id);
  const source = await readIcon(id);
  const svg = new TextEncoder().encode(source);
  const dataURL = `data:image/svg+xml;base64,${btoa(Array.from(svg, (byte) => String.fromCharCode(byte)).join(""))}`;
  // Named after its content, so the same icon is stored once however often it is used.
  const digest = await crypto.subtle.digest("SHA-1", svg);
  const fileId = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

  const image = new Image();
  image.src = dataURL;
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

  const { x, y } = freeSpot(api);

  const [element] = convertToExcalidrawElements([
    { type: "image", fileId: file.id, status: "saved", x: x - width / 2, y: y - height / 2, width, height },
  ]);
  api.setActiveTool({ type: "selection" });
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), element],
    appState: { selectedElementIds: { [element.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  // After the element: the other way round shows a grey placeholder for a moment.
  api.addFiles([file]);
}
