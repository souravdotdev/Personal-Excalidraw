/** A 1×1 red PNG. */
export const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const element = (id: string, type: string, x: number, y: number, extra: object = {}) => ({
  id,
  type,
  x,
  y,
  width: 120,
  height: 80,
  version: 3,
  versionNonce: 1234,
  ...extra,
});

/**
 * A drawing as another tool might have written it: a shape, a label bound to
 * it, free text and an embedded image, with many optional fields left out.
 */
export const SEEDED_DRAWING = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "https://excalidraw.com",
  elements: [
    element("box", "rectangle", 300, 250, { boundElements: [{ type: "text", id: "label" }] }),
    element("label", "text", 330, 278, {
      width: 60,
      height: 25,
      text: "Server",
      originalText: "Server",
      fontSize: 20,
      fontFamily: 5,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: "box",
    }),
    element("note", "text", 500, 200, { height: 25, text: "A note", fontSize: 20, fontFamily: 5 }),
    element("picture", "image", 600, 350, { fileId: "red-dot", status: "pending", scale: [1, 1] }),
  ],
  appState: { viewBackgroundColor: "#ffffff" },
  files: {
    "red-dot": {
      id: "red-dot",
      mimeType: "image/png",
      dataURL: `data:image/png;base64,${PNG_BASE64}`,
      created: 1700000000000,
    },
  },
});
