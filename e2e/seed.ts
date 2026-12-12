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

const sized = (id: string, type: string, x: number, y: number, width: number, height: number, extra: object = {}) =>
  element(id, type, x, y, { width, height, ...extra });

const labelOf = (containerId: string, text: string, wrapped = text) =>
  sized(`${containerId}-label`, "text", 0, 0, 40, 25, { containerId, text: wrapped, originalText: text });

/**
 * A small diagram: two labelled shapes joined by a labelled arrow, an image
 * with an arrow leading nowhere, a title, and a shape that has been deleted.
 */
export const ARCHITECTURE = JSON.stringify({
  type: "excalidraw",
  version: 2,
  elements: [
    sized("title", "text", 100, 20, 200, 50, { text: "Production\nsetup", originalText: "Production\nsetup" }),
    sized("web", "rectangle", 100, 100, 160, 80, {
      boundElements: [{ type: "text", id: "web-label" }, { type: "arrow", id: "query" }],
    }),
    // As the editor stores a label: wrapped to fit in `text`, as typed in `originalText`.
    labelOf("web", "Web app", "Web\napp"),
    sized("db", "ellipse", 500, 100, 160, 80.4, { boundElements: [{ type: "text", id: "db-label" }] }),
    labelOf("db", "Postgres"),
    sized("query", "arrow", 268, 140, 224, 0, {
      points: [[0, 0], [224, 0]],
      startBinding: { elementId: "web", focus: 0, gap: 8 },
      endBinding: { elementId: "db", focus: 0, gap: 8 },
      boundElements: [{ type: "text", id: "query-label" }],
    }),
    labelOf("query", "SQL"),
    sized("logo", "image", 100, 300, 48, 48, { fileId: "red-dot" }),
    sized("loose", "arrow", 160, 324, 90, 40, {
      points: [[0, 0], [90, 40]],
      startBinding: { elementId: "logo", focus: 0, gap: 8 },
      endBinding: null,
    }),
    sized("removed", "rectangle", 0, 0, 10, 10, { isDeleted: true }),
  ],
  appState: { viewBackgroundColor: "#ffffff" },
  files: {
    "red-dot": { id: "red-dot", mimeType: "image/png", dataURL: `data:image/png;base64,${PNG_BASE64}`, created: 1 },
  },
});
