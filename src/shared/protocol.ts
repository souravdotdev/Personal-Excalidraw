/**
 * HTTP API shared by the server and the web app.
 *
 * GET  /api/health
 * GET  /api/drawing?path=…   the file's content, its content hash in ETag
 * PUT  /api/drawing?path=…   save the body over the version named in If-Match
 * POST /api/drawing?path=…   create from the body; never overwrites
 * GET  /api/icons/categories   IconCategory[]
 * GET  /api/icons/svg?id=…     one icon as an SVG file
 * GET  /api/icons/search?q=…&category=…&offset=…&limit=…
 *      IconSearchResult, best match first; without q, everything in the category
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

export interface IconCategory {
  id: string;
  label: string;
}

export interface Icon {
  /** "<set prefix>:<name>", e.g. "logos:kubernetes". */
  id: string;
  name: string;
  /** The set it comes from, e.g. "Devicon". */
  set: string;
  category: string;
}

export interface IconSearchResult {
  icons: Icon[];
  /** Number of matches, of which `icons` is one page. */
  total: number;
}
