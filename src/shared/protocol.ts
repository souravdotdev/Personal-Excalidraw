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
 * GET  /api/library          the user's library, in .excalidrawlib format
 * PUT  /api/library          replace it with the body
 * GET  /api/trash            { entries: TrashEntry[] }, newest first
 * POST /api/trash?path=…     send a drawing or folder to the trash: TrashEntry
 * POST /api/trash/:id/restore  put it back; never overwrites: { path }
 * DELETE /api/trash/:id      remove one item for good
 * DELETE /api/trash          empty the trash
 * GET  /api/icons/categories   IconCategory[]
 * GET  /api/icons/svg?id=…     one image icon as an SVG file
 * GET  /api/icons/elements?id=…  one shape as editor elements, IconShape
 * GET  /api/icons/search?q=…&category=…&offset=…&limit=…
 *      IconSearchResult, best match first; without q, everything in the category.
 *      If nothing built in matches and no category is given, Iconify is searched.
 * POST /api/icons/keep?id=…    save an Iconify icon in the drawings folder, so
 *      that it works offline; does nothing for a built-in one
 * POST /mcp                  MCP over HTTP, for Claude Code
 * POST /api/tool/:name       run one of Claude's tools; the body is its arguments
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
  | "missing-base"
  | "unreachable";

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

export interface IconCategory {
  id: string;
  label: string;
}

export interface Icon {
  /** "<set prefix>:<name>", e.g. "logos:kubernetes". */
  id: string;
  /** An image is inserted as a picture; elements are inserted as editable shapes. */
  kind: "image" | "elements";
  name: string;
  /** The set it comes from, e.g. "Devicon". */
  set: string;
  category: string;
  /** Only on icons from Iconify rather than built in. */
  iconify?: { licence: string };
}

/** A shape's elements, as stored in the library it comes from. */
export interface IconShape {
  elements: { id: string; type: string }[];
}

export interface IconSearchResult {
  icons: Icon[];
  /** Number of matches, of which `icons` is one page. */
  total: number;
  /** Iconify should have been searched too, but couldn't be. */
  iconifyUnreachable?: boolean;
}
