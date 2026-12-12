import { DEFAULT_DRAWING, type App } from "./fixtures";

const url = (app: App, path: string) => `${app.url}/api/drawing?path=${encodeURIComponent(path)}`;

/** A small valid drawing holding one element with the given id. */
export const drawingWith = (id: string, padding = "") =>
  JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: [{ id, type: "rectangle", x: 0, y: 0, width: 10, height: 10 }],
    appState: {},
    files: {},
    padding,
  });

/** A drawing whose text elements say `lines`, with a shape, and deleted text saying "Forgotten". */
export const drawingSaying = (...lines: string[]) =>
  JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements: [
      ...lines.map((text, i) => ({ id: `t${i}`, type: "text", x: 0, y: i * 30, width: 100, height: 25, text, originalText: text })),
      { id: "gone", type: "text", x: 0, y: 0, width: 10, height: 10, text: "Forgotten", isDeleted: true },
      { id: "box", type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
    ],
    appState: {},
    files: {},
  });

export const getDrawing =(app: App, path = DEFAULT_DRAWING) => fetch(url(app, path));

export const createDrawing = (app: App, content: string, path = DEFAULT_DRAWING) =>
  fetch(url(app, path), { method: "POST", body: content });

/** Saves over the version identified by `etag`. */
export const saveDrawing = (app: App, content: string, etag: string | null, path = DEFAULT_DRAWING) =>
  fetch(url(app, path), {
    method: "PUT",
    headers: etag === null ? {} : { "If-Match": etag },
    body: content,
  });

/** The top level of the folder tree. */
export async function getTree(app: App) {
  return (await (await fetch(`${app.url}/api/tree`)).json()).children;
}

export const createFolder = (app: App, path: string) =>
  fetch(`${app.url}/api/folder?path=${encodeURIComponent(path)}`, { method: "POST" });

/** Renames or moves a drawing or folder. */
export const move = (app: App, from: string, to: string) =>
  fetch(`${app.url}/api/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from, to }),
  });

export const sendToTrash = (app: App, path: string) =>
  fetch(`${app.url}/api/trash?path=${encodeURIComponent(path)}`, { method: "POST" });

/** What is in the trash, newest first. */
export async function getTrash(app: App) {
  return (await (await fetch(`${app.url}/api/trash`)).json()).entries;
}

/** Sends something to the trash and gives the id it has there. */
export async function trashed(app: App, path: string): Promise<string> {
  return (await (await sendToTrash(app, path)).json()).id;
}

export const restore = (app: App, id: string) =>
  fetch(`${app.url}/api/trash/${id}/restore`, { method: "POST" });

export const deleteFromTrash = (app: App, id: string) =>
  fetch(`${app.url}/api/trash/${id}`, { method: "DELETE" });

export const emptyTrash = (app: App) => fetch(`${app.url}/api/trash`, { method: "DELETE" });

export async function etagOf(app: App, path = DEFAULT_DRAWING): Promise<string> {
  return (await getDrawing(app, path)).headers.get("ETag")!;
}

/** What the app's own page sends; the folder picker's routes refuse requests without it. */
export const FROM_APP = { "X-Excalidraw-App": "1" };

const json = { ...FROM_APP, "Content-Type": "application/json" };

/** The sub-folders of `path`, or of the folder in use if there is no path. */
export const browse = (app: App, path?: string, headers: Record<string, string> = FROM_APP) =>
  fetch(`${app.url}/api/browse${path === undefined ? "" : `?path=${encodeURIComponent(path)}`}`, { headers });

export const makeFolder = (app: App, parent: unknown, name: unknown) =>
  fetch(`${app.url}/api/browse/folder`, { method: "POST", headers: json, body: JSON.stringify({ parent, name }) });

export const getDrawingsFolder = (app: App, headers: Record<string, string> = FROM_APP) =>
  fetch(`${app.url}/api/drawings-folder`, { headers });

/** The kept Versions of a drawing, newest first. */
export async function getVersions(app: App, path = DEFAULT_DRAWING): Promise<{ id: string; date: string; path: string }[]> {
  const response = await fetch(`${app.url}/api/history?path=${encodeURIComponent(path)}`, { headers: FROM_APP });
  if (!response.ok) throw new Error(`History: ${response.status} ${await response.text()}`);
  return (await response.json()).versions;
}

/**
 * Creates a drawing once the history has kept whatever it found when the
 * folder was opened, so that a test knows which versions to expect. (History
 * requests wait their turn behind that.)
 */
export async function create(app: App, content: string, path = DEFAULT_DRAWING) {
  await getVersions(app, path);
  const response = await createDrawing(app, content, path);
  if (!response.ok) throw new Error(`Create: ${response.status} ${await response.text()}`);
}

/** The content of one kept Version of a drawing. */
export const getVersion = (app: App, path: string, id: string, headers: Record<string, string> = FROM_APP) =>
  fetch(`${app.url}/api/history/version?path=${encodeURIComponent(path)}&id=${encodeURIComponent(id)}`, { headers });

export const setDrawingsFolder =(app: App, path: unknown) =>
  fetch(`${app.url}/api/drawings-folder`, { method: "PUT", headers: json, body: JSON.stringify({ path }) });
