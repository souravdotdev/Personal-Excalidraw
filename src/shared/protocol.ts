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
 * GET  /api/browse?path=…   FolderListing: the sub-folders of a folder inside the browse root
 *      (the user's home folder); default the folder in use. Names only, no hidden ones
 * POST /api/browse/folder    { parent, name }: create a folder inside the browse root: { path }
 * GET  /api/drawings-folder  DrawingsFolder, the folder in use
 * PUT  /api/drawings-folder  { path }: use another folder, live; remembered across restarts
 *      The four above need the X-Excalidraw-App header, and take absolute paths.
 * GET  /api/history?path=…   { versions: Version[] }, the drawing's kept Versions, newest first,
 *      following it across renames and moves
 * GET  /api/history/version?path=…&id=…  the drawing's content as it was in that Version
 * GET  /api/history/status  HistoryStatus: whether the history is working, and if it is large
 * POST /api/history/keep     keep a version of whatever changed now, as before a restore
 * POST /api/history/tidy    make the history as small as it can be, keeping every Version:
 *      HistoryStatus afterwards
 *      These five need the X-Excalidraw-App header. If the history can't be used they
 *      answer 503 with a message fit to show; saving goes on regardless.
 * GET  /api/search?q=…       { results: SearchResult[] }, drawings in the folder in use
 *      whose name or text matches every word, names first; at most 50. Needs the
 *      X-Excalidraw-App header.
 * GET  /api/export?path=…    { existing: string[] }: the names of the drawing's exports already on disk
 * POST /api/export?path=…    ExportRequest: write exports beside the drawing: { written: ExportedFile[] }
 *      The two above need the X-Excalidraw-App header.
 * POST /api/snippets/code    RenderCodeRequest: a code snippet's picture, as SVG.
 * GET  /api/snippets         { snippets: SavedSnippet[] }, the Snippets panel's, newest first
 * POST /api/snippets         NewSavedSnippet: keep one: SavedSnippet
 * PATCH /api/snippets/:id    SavedSnippetChange: rename it or change it: SavedSnippet
 * DELETE /api/snippets/:id   stop keeping it
 *      The five above need the X-Excalidraw-App header.
 * WS   /ws                     the tab bridge: ServerMessage and TabMessage, as JSON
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
  | "unreachable"
  /** The drawings folder itself is missing, not just something in it. */
  | "no-drawings-folder";

export interface ErrorBody {
  error: ErrorCode;
  message: string;
}

/** Response to a write: the content hash of what is now on disk. */
export interface WriteResult {
  hash: string;
}

export const DRAWING_EXTENSION = ".excalidraw";

/** The kinds of file a drawing can be exported to. "Plan.excalidraw" gives "Plan.excalidraw.svg". */
export const EXPORT_FORMATS = ["svg", "png"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Body of POST /api/export. Files of the same name are only replaced if `replace` is true. */
export interface ExportRequest {
  replace: boolean;
  files: { format: ExportFormat; base64: string }[];
}

/** One file an export wrote, by its name and its size in bytes. */
export interface ExportedFile {
  name: string;
  size: number;
}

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

/** A drawing the quick switcher found. */
export interface SearchResult {
  path: string;
  name: string;
  /** The folder it is in; "" for the top of the drawings folder. */
  folder: string;
  /** Names that match come first. */
  match: "name" | "content";
  /** For a content match: the line of text that matched, shortened around the first hit. */
  excerpt?: string;
}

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

/** An earlier state of a drawing, kept in its history. */
export interface Version {
  id: string;
  /** When it was kept, ISO 8601. */
  date: string;
  /** Where the drawing was then, relative to the drawings folder. */
  path: string;
}

/** Whether versions are being kept, and whether the history has grown large. */
export interface HistoryStatus {
  /** Why not, fit to show; absent while the history works. */
  problem?: string;
  /** Present when the history takes up so much disk that tidying it is worth offering. */
  large?: { bytes: number };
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

/** The folder drawings are kept in now. Paths are absolute, as on the user's Mac. */
export interface DrawingsFolder {
  path: string;
  /** The last part of `path`. */
  name: string;
  /** The top of what can be browsed. */
  root: string;
  /** Set when the folder that was chosen earlier is gone and another is used instead. */
  notice?: string;
}

/** The sub-folders of one folder, for choosing a drawings folder. */
export interface FolderListing {
  path: string;
  root: string;
  /** The folder above, or null at the root. */
  parent: string | null;
  folders: { name: string; path: string }[];
  /** The drawings folder, when it is gone and the nearest folder above it is listed instead. */
  missing?: string;
}

// The tab bridge. Each tab keeps a WebSocket open. One tab at a time is the
// active one, the only one that edits: a tab sends "claim" to become it, and is
// told "active" once the previous one has let go.

export const BRIDGE_PATH = "/ws";

/**
 * Sent by the app's own page on requests that may reach Iconify. A web page on
 * another site can make the browser send a GET, but not with a header like this.
 */
export const APP_HEADER = "X-Excalidraw-App";

/**
 * What the server can ask of the active tab. To add one: describe it here,
 * handle it in the web app's `connectBridge` handlers, and call
 * `bridge.request` on the server.
 */
export interface TabRequests {
  /** Save any unsaved changes and stop editing: another tab is taking over. */
  release: { params: Record<string, never>; result: null };
  /**
   * Make a new drawing from `elements`, save it and open it. Fails, changing
   * nothing, if there is a drawing at `path` or the user is busy drawing.
   */
  create_drawing: { params: { path: string; elements: ElementSpec[] }; result: { path: string; ids: string[] } };
  /** A PNG (base64) of the drawing, or of just the elements `elementIds`. */
  screenshot_drawing: { params: { path: string; elementIds?: string[] }; result: { png: string } };
  /**
   * Change a drawing that exists: opens it, then applies `remove`, `update`
   * and `add` as one undo step. Fails, changing nothing, if an id isn't in the
   * drawing, the user is busy drawing, or the pre-edit copy can't be made.
   */
  edit_drawing: { params: { path: string } & DrawingEdit; result: EditResult };
}

/** What Claude changes in one edit. */
export interface DrawingEdit {
  /** New elements. Arrows may start or end at elements already in the drawing. */
  add?: ElementSpec[];
  update?: ElementChange[];
  /** Ids of elements to delete. Their labels go with them. */
  remove?: string[];
}

/** New values for an element that is in the drawing. Only what is given changes. */
export interface ElementChange {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  /** Replaces the words in a shape or on an arrow; "" removes them. */
  label?: string;
  /** Replaces the content of a free `text` element. */
  text?: string;
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: "solid" | "hachure" | "cross-hatch";
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  roughness?: number;
  opacity?: number;
  fontSize?: number;
}

export interface EditResult {
  path: string;
  /** Ids of the new elements (labels aren't listed). */
  added: string[];
  updated: string[];
  removed: string[];
  /** Hash of the file as the tab saved it after the edit. For the server; not shown to Claude. */
  saved: string;
}

/**
 * An element as Claude describes it. The editor fills in whatever is left out,
 * including the label's text element, and places an arrow between the shapes
 * named in `start` and `end`.
 */
export interface ElementSpec {
  type: "rectangle" | "ellipse" | "diamond" | "text" | "arrow" | "line" | "icon";
  /** For an `icon`: its id from the icon search, e.g. "logos:kubernetes". */
  icon?: string;
  /** Lets arrows refer to this element. Made up if left out. */
  id?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  /** The words in a shape or arrow. */
  label?: string;
  /** The content of a free `text` element. */
  text?: string;
  start?: { id: string };
  end?: { id: string };
  /** Of a line or arrow, relative to its x and y. */
  points?: [number, number][];
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: "solid" | "hachure" | "cross-hatch";
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  roughness?: number;
  opacity?: number;
  fontSize?: number;
}

export type TabRequestName = keyof TabRequests;

export type ServerMessage =
  | { type: "active" }
  /** The folder drawings are kept in was changed, by this or another tab. */
  | { type: "folder"; path: string }
  | {
      [N in TabRequestName]: { type: "request"; id: number; name: N; params: TabRequests[N]["params"] };
    }[TabRequestName];

export type TabMessage =
  | { type: "claim" }
  /** The answer to the request with the same id. */
  | { type: "response"; id: number; result: unknown }
  | { type: "response"; id: number; error: string };
