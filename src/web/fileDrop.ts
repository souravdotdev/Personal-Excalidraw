// Files dragged into the app. Left to itself, the editor loads a dropped drawing
// over the open one, and autosave then writes it to the open drawing's file.
import { loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import { useEffect, useRef } from "react";

/** Image types the editor puts on the canvas. */
const IMAGES = ["png", "jpeg", "svg+xml", "gif", "webp", "bmp", "x-icon", "avif", "jfif"].map(
  (type) => `image/${type}`,
);

/** The `type` field of a JSON file, which is what says what it holds. */
function typeOf(text: string): unknown {
  try {
    return JSON.parse(text)?.type;
  } catch {
    return undefined;
  }
}

/** Whether the editor can have the file without replacing the open drawing. */
async function isForEditor(file: File): Promise<boolean> {
  if (!IMAGES.includes(file.type)) return typeOf(await file.text()) === "excalidrawlib";
  // These two can carry a whole drawing, which the editor would load.
  if (file.type !== "image/png" && file.type !== "image/svg+xml") return true;
  return loadFromBlob(file, null, null).then(
    () => false,
    () => true,
  );
}

/** The content of a drawing file made from a dropped file. Rejects if it holds no drawing. */
export async function toDrawing(file: File): Promise<string> {
  const text = await file.text();
  // Kept byte for byte.
  if (typeOf(text) === "excalidraw") return text;
  const { elements, appState, files } = await loadFromBlob(file, null, null).catch(() => {
    throw new Error("It isn't an Excalidraw drawing.");
  });
  return serializeAsJSON(elements, appState, files, "local");
}

/**
 * Takes every file drop before the editor sees it. Drawings go to `onDrawings`;
 * images and shape libraries are handed on to the editor.
 */
export function useFileDrop(onDrawings: (files: File[]) => void) {
  const handler = useRef(onDrawings);
  handler.current = onDrawings;

  useEffect(() => {
    /** Drops we have looked at and are passing on. */
    const passedOn = new WeakSet<Event>();

    // Without this, dropping outside the canvas makes the browser open the file.
    function allow(event: DragEvent) {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    }

    async function take(event: DragEvent) {
      if (passedOn.has(event) || !event.dataTransfer?.files.length) return;
      // Now, because by the time the files have been read it is too late.
      event.preventDefault();
      event.stopPropagation();
      const { target, clientX, clientY } = event;
      const files = [...event.dataTransfer.files];

      const forEditor = await Promise.all(files.map(isForEditor));
      const drawings = files.filter((_, index) => !forEditor[index]);
      if (drawings.length > 0) return handler.current(drawings);

      const dataTransfer = new DataTransfer();
      for (const file of files) dataTransfer.items.add(file);
      const again = new DragEvent("drop", { bubbles: true, cancelable: true, clientX, clientY, dataTransfer });
      passedOn.add(again);
      target?.dispatchEvent(again);
    }

    // On the way down, so before anything in the page.
    window.addEventListener("dragover", allow, true);
    window.addEventListener("drop", take, true);
    return () => {
      window.removeEventListener("dragover", allow, true);
      window.removeEventListener("drop", take, true);
    };
  }, []);
}
