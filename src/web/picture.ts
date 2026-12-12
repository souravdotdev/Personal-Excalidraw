import type { BinaryFileData, DataURL } from "@excalidraw/excalidraw/types";

/**
 * An SVG as the editor stores images: a file embedded in the drawing, named
 * after its content so the same picture is stored once however often it is
 * used. It is decoded first, so that its size is known and any fonts inside it
 * are ready before it is first drawn.
 */
export async function svgPicture(source: string): Promise<{ file: BinaryFileData; width: number; height: number }> {
  const svg = new TextEncoder().encode(source);
  const dataURL = `data:image/svg+xml;base64,${btoa(Array.from(svg, (byte) => String.fromCharCode(byte)).join(""))}`;
  const digest = await crypto.subtle.digest("SHA-1", svg);
  const fileId = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

  const image = new Image();
  image.src = dataURL;
  await image.decode();

  return {
    file: {
      id: fileId as BinaryFileData["id"],
      mimeType: "image/svg+xml",
      dataURL: dataURL as DataURL,
      created: Date.now(),
    },
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}
