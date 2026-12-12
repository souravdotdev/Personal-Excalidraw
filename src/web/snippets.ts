// Putting a Snippet's picture into the drawing, and changing it later.
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImageElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { snippetOf, type CodeSource, type NoteSource, type Snippet } from "../shared/snippet";
import { renderCode } from "./api";
import { renderNote } from "./note";
import { OWN_COLOURS, repainted, svgPicture } from "./picture";
import { freeSpot } from "./placement";

/** A drawn snippet, ready to go into the drawing. */
export interface SnippetPicture {
  file: BinaryFileData;
  snippet: Snippet;
}

/** Has the server draw the code, and gets the picture ready. */
export async function drawCode(code: CodeSource): Promise<SnippetPicture> {
  const { file, width, height } = await svgPicture(await renderCode(code));
  return { file: { ...file, mimeType: OWN_COLOURS }, snippet: { kind: "code", version: 1, ...code, width, height } };
}

/** Draws the note here in the page, and gets the picture ready. */
export async function drawNote(note: NoteSource): Promise<SnippetPicture> {
  const { file, width, height } = await svgPicture(await renderNote(note));
  return {
    file: { ...file, mimeType: OWN_COLOURS },
    snippet: { kind: "note", version: 1, source: note.source, theme: note.theme, width, height },
  };
}

/**
 * The files of a drawing being shown, with the pictures of Snippets made before
 * they were filed to keep their colours now filed so, and old dark cards painted
 * as they are now. Opening a drawing doesn't
 * write it; the next save does.
 */
export function keepColours(elements: readonly Partial<ExcalidrawElement>[], files: BinaryFiles): BinaryFiles {
  const kept = { ...files };
  for (const element of elements) {
    if (element.type !== "image" || !element.fileId || !snippetOf(element as ExcalidrawImageElement)) continue;
    const file = kept[element.fileId];
    if (file) kept[element.fileId] = { ...file, mimeType: OWN_COLOURS, dataURL: repainted(file.dataURL) };
  }
  return kept;
}

/** Adds the snippet in the middle of what is on screen, selected, as one undo step. */
export function insertSnippet(api: ExcalidrawImperativeAPI, { file, snippet }: SnippetPicture) {
  const { x, y } = freeSpot(api);
  const [picture] = convertToExcalidrawElements([
    {
      type: "image",
      fileId: file.id,
      status: "saved",
      x: x - snippet.width / 2,
      y: y - snippet.height / 2,
      width: snippet.width,
      height: snippet.height,
      customData: { snippet },
    },
  ]);
  api.setActiveTool({ type: "selection" });
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), picture],
    appState: { selectedElementIds: { [picture.id]: true }, selectedGroupIds: {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  // After the element: the other way round shows a grey placeholder for a moment.
  api.addFiles([file]);
}

/**
 * Shows the new picture in place of the old, where it was and at the scale the
 * user gave it, as one undo step.
 */
export function replaceSnippet(api: ExcalidrawImperativeAPI, id: string, { file, snippet }: SnippetPicture) {
  const elements = api.getSceneElementsIncludingDeleted();
  const element = elements.find((candidate) => candidate.id === id) as ExcalidrawImageElement | undefined;
  const before = snippetOf(element);
  if (!element || element.isDeleted || !before) throw new Error("The snippet isn't in the drawing any more.");
  const scale = element.width / before.width;

  // Before the element points at it, so that it never shows as missing.
  api.addFiles([file]);
  const replaced = newElementWith(element, {
    fileId: file.id,
    width: snippet.width * scale,
    height: snippet.height * scale,
    // A crop of the old picture means nothing for the new one.
    crop: null,
    customData: { ...element.customData, snippet },
  });
  api.updateScene({
    elements: elements.map((candidate) => (candidate.id === id ? replaced : candidate)),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}
