/**
 * HTTP API shared by the server and the web app.
 *
 * GET  /api/health
 * GET  /api/tree             { children: TreeNode[] }, the drawings folder
 * GET  /api/drawing?path=…   the file's content, its content hash in ETag
 * PUT  /api/drawing?path=…   save the body over the version named in If-Match
 * POST /api/drawing?path=…   create from the body; never overwrites
 * POST /api/folder?path=…    create a folder; never overwrites
 * POST /api/move             { from, to }: rename or move; never overwrites
 * GET  /api/trash            { entries: TrashEntry[] }, newest first
 * POST /api/trash?path=…     send a drawing or folder to the trash: TrashEntry
 * POST /api/trash/:id/restore  put it back; never overwrites: { path }
 * DELETE /api/trash/:id      remove one item for good
 * DELETE /api/trash          empty the trash
 *
 * Paths are relative to the drawings folder and use "/".
 */

/** Errors are returned as JSON: { error: ErrorCode, message: string }. */
export type ErrorCode =
  | "invalid-path"
  | "invalid-content"
  | "not-found"
  | "exists"
  | "stale"
  | "damaged"
  | "missing-base";

export interface ErrorBody {
  error: ErrorCode;
  message: string;
}

/** Response to a write: the content hash of what is now on disk. */
export interface WriteResult {
  hash: string;
}

export const DRAWING_EXTENSION = ".excalidraw";

/** Body of POST /api/move. `to` is the full new path, not the folder to put it in. */
export interface MoveRequest {
  from: string;
  to: string;
}

/** An entry in the drawings folder. Folders come before drawings, each by name. */
export type TreeNode =
  | { type: "folder"; name: string; path: string; children: TreeNode[] }
  /** `name` is the file name without the extension. */
  | { type: "drawing"; name: string; path: string };

/** Something waiting in the trash. */
export interface TrashEntry {
  id: string;
  /** Where it was, relative to the drawings folder. */
  originalPath: string;
  kind: "drawing" | "folder";
  /** Why it's here: the user deleted it, or it is a pre-edit copy. */
  reason: "deleted" | "before-ai-edit";
  /** ISO 8601. */
  trashedAt: string;
}
