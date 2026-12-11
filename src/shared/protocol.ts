/**
 * HTTP API shared by the server and the web app.
 *
 * GET  /api/health
 * GET  /api/drawing?path=…   the file's content, its content hash in ETag
 * POST /api/drawing?path=…   create from the body; never overwrites
 */

/** Errors are returned as JSON: { error: ErrorCode, message: string }. */
export type ErrorCode =
  | "invalid-path"
  | "invalid-content"
  | "not-found"
  | "exists"
  | "damaged";

export interface ErrorBody {
  error: ErrorCode;
  message: string;
}

/** Response to a write: the content hash of what is now on disk. */
export interface WriteResult {
  hash: string;
}

export const DRAWING_EXTENSION = ".excalidraw";
