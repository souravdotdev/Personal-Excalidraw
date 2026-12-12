// Turns a drawing into the files "Export to folder" writes, with the editor's own export.
import { exportToBlob, exportToSvg, loadFromBlob } from "@excalidraw/excalidraw";
import { EXPORT_FORMATS, type ExportFormat } from "../shared/protocol";

export interface ExportOptions {
  formats: ExportFormat[];
  /** Puts the drawing inside each file, so it can be dropped back into the app. */
  embed: boolean;
  /** How many pixels the PNG has per unit of the drawing. */
  scale: number;
}

export const DEFAULT_EXPORT: ExportOptions = { formats: [...EXPORT_FORMATS], embed: true, scale: 2 };

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // In pieces, so that a big image doesn't overflow the call stack.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/** The files for a drawing, given the content of its file. */
export async function renderExports(content: string, options: ExportOptions) {
  const scene = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
  const elements = scene.elements.filter((element) => !element.isDeleted);
  // Always on a light background, so that the export reads on any page.
  const appState = {
    ...scene.appState,
    exportBackground: true,
    exportWithDarkMode: false,
    exportEmbedScene: options.embed,
  };
  const files = scene.files;

  const rendered: { format: ExportFormat; base64: string }[] = [];
  for (const format of options.formats) {
    if (format === "svg") {
      const svg = await exportToSvg({ elements, appState, files });
      rendered.push({ format, base64: toBase64(new TextEncoder().encode(svg.outerHTML)) });
    } else {
      const blob = await exportToBlob({
        elements,
        appState,
        files,
        mimeType: "image/png",
        getDimensions: (width: number, height: number) => ({ width: width * options.scale, height: height * options.scale, scale: options.scale }),
      });
      rendered.push({ format, base64: toBase64(new Uint8Array(await blob.arrayBuffer())) });
    }
  }
  return rendered;
}
