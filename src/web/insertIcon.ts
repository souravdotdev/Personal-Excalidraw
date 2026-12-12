import { CaptureUpdateAction, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { displayName } from "../shared/iconName";
import { keepIcon, readIcon } from "./api";
import { iconLabel, LABEL_GAP, loadLabelFont } from "./iconLabel";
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

/** Adds the icon with its name under it, in the middle of what is on screen, selected, as one undo step. */
export async function insertIcon(api: ExcalidrawImperativeAPI, id: string) {
  const [{ file, width, height }] = await Promise.all([loadIcon(id), loadLabelFont()]);

  const [picture] = convertToExcalidrawElements([
    { type: "image", fileId: file.id, status: "saved", x: 0, y: 0, width, height },
  ]);
  // Grouped, so that the picture and its name move together.
  const groupId = crypto.randomUUID();
  const label = iconLabel({ text: displayName(id), imageId: picture.id, box: { x: 0, y: 0, width, height }, groupId });

  // The two as one block, with its middle in the middle of what is on screen.
  const blockWidth = Math.max(width, label.width);
  const blockHeight = height + LABEL_GAP + label.height;
  const { x, y } = freeSpot(api);
  const dx = x - blockWidth / 2 + (blockWidth - width) / 2;
  const dy = y - blockHeight / 2;
  const placed = [
    { ...picture, x: picture.x + dx, y: picture.y + dy, groupIds: [groupId] },
    { ...label, x: label.x + dx, y: label.y + dy },
  ];

  api.setActiveTool({ type: "selection" });
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...placed],
    appState: {
      selectedElementIds: Object.fromEntries(placed.map((element) => [element.id, true as const])),
      selectedGroupIds: { [groupId]: true },
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  // After the elements: the other way round shows a grey placeholder for a moment.
  api.addFiles([file]);
}
