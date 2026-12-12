import { APP_HEADER } from "../shared/protocol";
import type { NewSavedSnippet, RenderCodeRequest, SavedSnippet, SavedSnippetChange } from "../shared/snippet";
import type {
  ErrorBody,
  DrawingsFolder,
  ErrorCode,
  ExportedFile,
  ExportFormat,
  ExportRequest,
  FolderListing,
  HistoryStatus,
  IconCategory,
  IconSearchResult,
  IconShape,
  MoveRequest,
  SearchResult,
  TrashEntry,
  TreeNode,
  Version,
  WriteResult,
} from "../shared/protocol";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: ErrorCode,
  ) {
    super(message);
  }
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  // Tells the server this is the app itself, not a page on another site.
  const headers = new Headers(init?.headers);
  headers.set(APP_HEADER, "1");
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    const body: Partial<ErrorBody> = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.message ?? response.statusText, body.error);
  }
  return response;
}

const drawingUrl = (path: string) => `/api/drawing?path=${encodeURIComponent(path)}`;

const hashIn = (response: Response) => response.headers.get("ETag")!.replaceAll('"', "");

export async function readTree(): Promise<TreeNode[]> {
  const response = await request("/api/tree", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  return (await response.json()).children;
}

export async function createFolder(path: string): Promise<void> {
  await request(`/api/folder?path=${encodeURIComponent(path)}`, { method: "POST" });
}

/** Creates a folder and any above it that are missing. */
export async function ensureFolder(path: string): Promise<void> {
  const segments = path ? path.split("/") : [];
  for (let depth = 1; depth <= segments.length; depth++) {
    try {
      await createFolder(segments.slice(0, depth).join("/"));
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "exists")) throw error;
    }
  }
}

export async function move(from: string, to: string): Promise<void> {
  await request("/api/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from, to } satisfies MoveRequest),
  });
}

/** Copies a drawing next to the original under a free name, and returns where the copy is. */
export async function duplicateDrawing(path: string): Promise<string> {
  const response = await request(`/api/duplicate?path=${encodeURIComponent(path)}`, { method: "POST" });
  return (await response.json()).path;
}

export async function moveToTrash(path: string): Promise<void> {
  await request(`/api/trash?path=${encodeURIComponent(path)}`, { method: "POST" });
}

/** What is in the trash, newest first. */
export async function readTrash(): Promise<TrashEntry[]> {
  const response = await request("/api/trash", { cache: "no-store" });
  return (await response.json()).entries;
}

/** Puts an item back and returns where it ended up. */
export async function restoreFromTrash(id: string): Promise<string> {
  const response = await request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: "POST" });
  return (await response.json()).path;
}

export async function deleteFromTrash(id: string): Promise<void> {
  await request(`/api/trash/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function emptyTrash(): Promise<void> {
  await request("/api/trash", { method: "DELETE" });
}

export async function readDrawing(path: string): Promise<{ content: string; hash: string }> {
  const response = await request(drawingUrl(path));
  return { content: await response.text(), hash: hashIn(response) };
}

/**
 * The content hash of the drawing's file as it is now, without fetching it.
 * Rejects if there is no file, or it can't be read as a drawing.
 */
export async function readHash(path: string): Promise<string> {
  return hashIn(await request(drawingUrl(path), { method: "HEAD", signal: AbortSignal.timeout(10_000) }));
}

/** Saves over the version identified by `baseHash`. */
export async function saveDrawing(path: string, content: string, baseHash: string): Promise<WriteResult> {
  const response = await request(drawingUrl(path), {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": `"${baseHash}"` },
    body: content,
    // A request that hangs counts as a failed save, so it gets retried.
    signal: AbortSignal.timeout(30_000),
  });
  return response.json();
}

/** The user's library, in .excalidrawlib format. */
export async function readLibrary(): Promise<string> {
  return (await request("/api/library", { cache: "no-store" })).text();
}

export async function saveLibrary(content: string): Promise<void> {
  await request("/api/library", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: content,
    signal: AbortSignal.timeout(30_000),
  });
}

export const iconUrl = (id: string) => `/api/icons/svg?id=${encodeURIComponent(id)}`;

/** The icon's SVG source. */
export async function readIcon(id: string): Promise<string> {
  return (await request(iconUrl(id))).text();
}

/** Has the server save a copy of the icon, if it needs one to work offline. */
export async function keepIcon(id: string): Promise<void> {
  await request(`/api/icons/keep?id=${encodeURIComponent(id)}`, { method: "POST" });
}

/** The elements of a hand-drawn shape. */
export async function readShape(id: string): Promise<IconShape> {
  return (await request(`/api/icons/elements?id=${encodeURIComponent(id)}`)).json();
}

export async function readIconCategories(): Promise<IconCategory[]> {
  return (await request("/api/icons/categories")).json();
}

export async function searchIcons(
  { query, category, offset = 0 }: { query: string; category: string; offset?: number },
  signal?: AbortSignal,
): Promise<IconSearchResult> {
  const params = new URLSearchParams({ q: query, category, offset: String(offset) });
  return (await request(`/api/icons/search?${params}`, { signal })).json();
}

export async function createDrawing(path: string, content: string): Promise<WriteResult> {
  const response = await request(drawingUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: content,
  });
  return response.json();
}

/** Puts a copy of the drawing as saved in the trash, before Claude changes it. Throws if that fails. */
export async function copyBeforeEdit(path: string): Promise<void> {
  await request(`/api/drawing/pre-edit-copy?path=${encodeURIComponent(path)}`, { method: "POST" });
}

/** Drawings whose name or text matches every word of `query`, names first. */
export async function searchDrawings(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await request(`/api/search?q=${encodeURIComponent(query)}`, { cache: "no-store", signal });
  return (await response.json()).results;
}

/** The folder drawings are kept in now. */
export async function readDrawingsFolder(): Promise<DrawingsFolder> {
  return (await request("/api/drawings-folder", { cache: "no-store" })).json();
}

/** Makes the server use another folder, for everything, from now on. */
export async function selectDrawingsFolder(path: string): Promise<DrawingsFolder> {
  const response = await request("/api/drawings-folder", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  return response.json();
}

/** Whether versions of the drawings are being kept. */
export async function readHistoryStatus(): Promise<HistoryStatus> {
  return (await request("/api/history/status", { cache: "no-store", signal: AbortSignal.timeout(10_000) })).json();
}

/** Makes the history as small as it can be, keeping every Version. */
export async function tidyHistory(): Promise<HistoryStatus> {
  return (await request("/api/history/tidy", { method: "POST" })).json();
}

/** The kept Versions of a drawing, newest first. */
export async function readVersions(path: string): Promise<Version[]> {
  const response = await request(`/api/history?path=${encodeURIComponent(path)}`, { cache: "no-store" });
  return (await response.json()).versions;
}

/** The drawing's content as it was in one Version. */
export async function readVersion(path: string, id: string): Promise<string> {
  const query = `path=${encodeURIComponent(path)}&id=${encodeURIComponent(id)}`;
  return (await request(`/api/history/version?${query}`, { cache: "no-store" })).text();
}

/** Keeps a version of whatever changed, now. Rejects if the history can't be used. */
export async function keepVersion(): Promise<void> {
  await request("/api/history/keep", { method: "POST" });
}

/** The sub-folders of a folder inside the browsable area; names only. */
export async function browseFolders(path?: string): Promise<FolderListing> {
  const query = path === undefined ? "" : `?path=${encodeURIComponent(path)}`;
  return (await request(`/api/browse${query}`, { cache: "no-store" })).json();
}

export async function createBrowsedFolder(parent: string, name: string): Promise<string> {
  const response = await request("/api/browse/folder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parent, name }),
  });
  return (await response.json()).path;
}

const exportUrl = (path: string) => `/api/export?path=${encodeURIComponent(path)}`;

/** The names of the drawing's exports already on disk. */
export async function readExports(path: string): Promise<string[]> {
  return (await (await request(exportUrl(path), { cache: "no-store" })).json()).existing;
}

/** Writes exports beside the drawing. Files of the same name are only replaced if `replace` is true. */
export async function writeExports(
  path: string,
  files: { format: ExportFormat; base64: string }[],
  replace: boolean,
): Promise<ExportedFile[]> {
  const response = await request(exportUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ replace, files } satisfies ExportRequest),
  });
  return (await response.json()).written;
}

/** The Snippets panel's saved snippets, newest first. */
export async function readSavedSnippets(): Promise<SavedSnippet[]> {
  const response = await request("/api/snippets", { cache: "no-store" });
  return (await response.json()).snippets;
}

export async function createSavedSnippet(snippet: NewSavedSnippet): Promise<SavedSnippet> {
  const response = await request("/api/snippets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snippet),
  });
  return response.json();
}

export async function updateSavedSnippet(id: string, change: SavedSnippetChange): Promise<SavedSnippet> {
  const response = await request(`/api/snippets/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  return response.json();
}

export async function deleteSavedSnippet(id: string): Promise<void> {
  await request(`/api/snippets/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** A code snippet's picture, as SVG source. */
export async function renderCode(code: RenderCodeRequest, signal?: AbortSignal): Promise<string> {
  const response = await request("/api/snippets/code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(code),
    signal,
  });
  return response.text();
}
