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

export const getDrawing = (app: App, path = DEFAULT_DRAWING) => fetch(url(app, path));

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
