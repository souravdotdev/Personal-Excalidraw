import type { ErrorBody, ErrorCode, MoveRequest, TrashEntry, TreeNode, WriteResult } from "../shared/protocol";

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
  const response = await fetch(url, init);
  if (!response.ok) {
    const body: Partial<ErrorBody> = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.message ?? response.statusText, body.error);
  }
  return response;
}

const drawingUrl = (path: string) => `/api/drawing?path=${encodeURIComponent(path)}`;

export async function readTree(): Promise<TreeNode[]> {
  const response = await request("/api/tree", { cache: "no-store" });
  return (await response.json()).children;
}

export async function createFolder(path: string): Promise<void> {
  await request(`/api/folder?path=${encodeURIComponent(path)}`, { method: "POST" });
}

export async function move(from: string, to: string): Promise<void> {
  await request("/api/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from, to } satisfies MoveRequest),
  });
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
  return {
    content: await response.text(),
    hash: response.headers.get("ETag")!.replaceAll('"', ""),
  };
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

export async function createDrawing(path: string, content: string): Promise<WriteResult> {
  const response = await request(drawingUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: content,
  });
  return response.json();
}
