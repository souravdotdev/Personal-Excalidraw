// What the tab does when Claude asks for a drawing to be made, looked at or
// (soon) changed. Each request runs in its turn, like the user's own actions.
import { convertToExcalidrawElements, exportToBlob, loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { ElementSpec } from "../shared/protocol";
import { ApiError, createDrawing, ensureFolder, readDrawing } from "./api";
import type { TabHandlers } from "./bridgeClient";
import type { EditorHandle } from "./Editor";
import { parentOf } from "./paths";

/** What these requests need from the workspace. */
export interface ClaudeWorkspace {
  /** The open editor, if a drawing is open. */
  editor(): EditorHandle | null;
  /** The path of the open drawing, if any. */
  openPath(): string | undefined;
  /** Whether the app is still starting up. */
  loading(): boolean;
  /** Switches to a drawing, once the open one is saved. */
  open(path: string): Promise<void>;
  /** Runs a request in its turn, so it never overlaps with the user's own actions. */
  inTurn<T>(request: () => Promise<T>): Promise<T>;
}

/**
 * Throws if the user is in the middle of something that opening another
 * drawing would cut off. Claude is told to try again in a moment.
 */
export function assertNotBusy({ editor, loading }: ClaudeWorkspace) {
  if (loading()) throw new Error("The app is still opening. Try again in a moment.");
  const doing = editor()?.busy();
  if (doing) throw new Error(`The user is busy ${doing}. Nothing was changed. Try again in a moment.`);
}

/** Text is measured on a canvas, so the fonts have to be there first. */
const loadFonts = () => document.fonts.load('20px "Excalifont"').catch(() => []);

/** Checks that every id is used once and that arrows only join elements that are there. */
function checkIds(specs: ElementSpec[]) {
  const ids = new Set<string>();
  for (const { id } of specs) {
    if (id === undefined) continue;
    if (ids.has(id)) throw new Error(`Two elements have the id "${id}". Ids must be different.`);
    ids.add(id);
  }
  for (const { type, start, end } of specs) {
    for (const end_ of [start, end]) {
      if (end_ && !ids.has(end_.id)) {
        throw new Error(`An arrow starts or ends at "${end_.id}", but no element in this drawing has that id.`);
      }
    }
    if (type !== "arrow" && (start || end)) throw new Error("Only arrows have a `start` and an `end`.");
  }
}

function toSkeleton({ label, text, type, ...rest }: ElementSpec): ExcalidrawElementSkeleton {
  const skeleton: Record<string, unknown> = { ...rest, type, x: rest.x ?? 0, y: rest.y ?? 0 };
  if (type === "text") {
    if (text === undefined) throw new Error("A `text` element needs its `text`.");
    skeleton.text = text;
  } else if (text !== undefined) {
    throw new Error('Only a `text` element has `text`. Use `label` for words in a shape or on an arrow.');
  }
  if (label !== undefined) skeleton.label = { text: label };
  return skeleton as unknown as ExcalidrawElementSkeleton;
}

/** How far an arrow stops short of the shape it points at, and how long one with a loose end is. */
const GAP = 8;
const LOOSE_LENGTH = 120;

type Box = Pick<ExcalidrawElement, "x" | "y" | "width" | "height" | "angle" | "type">;

const centre = (box: Box): [number, number] => [box.x + box.width / 2, box.y + box.height / 2];

/** The point just outside `box`, on the line from its centre towards `towards`. */
function edgePoint(box: Box, towards: [number, number]): [number, number] {
  const [cx, cy] = centre(box);
  const angle = box.angle || 0;
  const dx = towards[0] - cx;
  const dy = towards[1] - cy;
  // The direction in the box's own, unrotated frame.
  const ux = dx * Math.cos(-angle) - dy * Math.sin(-angle);
  const uy = dx * Math.sin(-angle) + dy * Math.cos(-angle);
  const nx = Math.abs(ux) / (box.width / 2);
  const ny = Math.abs(uy) / (box.height / 2);
  const reach =
    box.type === "ellipse" ? 1 / Math.hypot(nx, ny) : box.type === "diamond" ? 1 / (nx + ny) : 1 / Math.max(nx, ny);
  const k = Math.min(reach + GAP / (Math.hypot(ux, uy) || 1), 1e6);
  return [cx + dx * k, cy + dy * k];
}

/**
 * Editor elements for what Claude described. The editor binds an arrow to the
 * shapes it names but doesn't put its ends there, so that is done here, from
 * the shapes as the editor sized them.
 */
export function toElements(specs: ElementSpec[]) {
  checkIds(specs);
  const skeletons = specs.map(toSkeleton);
  const sized = new Map(
    convertToExcalidrawElements(skeletons, { regenerateIds: false }).map((element) => [element.id, element]),
  );
  const shape = (end: { id: string } | undefined) => {
    const found = end && sized.get(end.id);
    if (found && (found.type === "arrow" || found.type === "line")) {
      throw new Error(`An arrow can only connect shapes or text, but "${found.id}" is a ${found.type}.`);
    }
    return found;
  };

  const placed = specs.map((spec, index) => {
    const skeleton = skeletons[index] as unknown as Record<string, unknown>;
    if (spec.type !== "arrow" || spec.points || !(spec.start || spec.end)) return skeletons[index];
    const from = shape(spec.start);
    const to = shape(spec.end);
    let start: [number, number];
    let end: [number, number];
    if (from && to) {
      start = edgePoint(from, centre(to));
      end = edgePoint(to, centre(from));
    } else if (from) {
      start = edgePoint(from, [centre(from)[0] + 1, centre(from)[1]]);
      end = [start[0] + LOOSE_LENGTH, start[1]];
    } else {
      end = edgePoint(to!, [centre(to!)[0] - 1, centre(to!)[1]]);
      start = [end[0] - LOOSE_LENGTH, end[1]];
    }
    return {
      ...skeleton,
      x: start[0],
      y: start[1],
      width: Math.abs(end[0] - start[0]),
      height: Math.abs(end[1] - start[1]),
      points: [[0, 0], [end[0] - start[0], end[1] - start[1]]],
    } as unknown as ExcalidrawElementSkeleton;
  });
  return convertToExcalidrawElements(placed, { regenerateIds: false });
}

/** Claude gets pictures no larger than this, in pixels along the longer side. */
const MAX_PICTURE_SIDE = 1600;

interface Scene {
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  background: string;
}

/**
 * What a drawing looks like now: as the open editor has it, unsaved changes
 * included, or else as it is on disk. Nothing is opened.
 */
async function sceneOf({ editor, openPath }: ClaudeWorkspace, path: string): Promise<Scene> {
  const api = openPath() === path ? editor()?.api() : null;
  if (api) {
    return { elements: api.getSceneElements(), files: api.getFiles(), background: api.getAppState().viewBackgroundColor };
  }
  const { content } = await readDrawing(path);
  const loaded = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
  return {
    elements: loaded.elements.filter((element) => !element.isDeleted),
    files: loaded.files,
    background: loaded.appState?.viewBackgroundColor ?? "#ffffff",
  };
}

/** The elements with these ids, with the labels of those that have one. */
function pick(elements: readonly ExcalidrawElement[], ids: string[]): ExcalidrawElement[] {
  const missing = ids.filter((id) => !elements.some((element) => element.id === id));
  if (missing.length > 0) {
    throw new Error(`The drawing has no element with the id ${missing.map((id) => `"${id}"`).join(", ")}.`);
  }
  return elements.filter(
    (element) =>
      ids.includes(element.id) || (element.type === "text" && element.containerId && ids.includes(element.containerId)),
  );
}

/** The bytes of a file, as base64 text. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

type ClaudeHandlers = Pick<TabHandlers, "create_drawing" | "screenshot_drawing">;

export function createClaudeRequests(workspace: ClaudeWorkspace): ClaudeHandlers {
  return {
    create_drawing: ({ path, elements }) => workspace.inTurn(async () => {
      assertNotBusy(workspace);
      await loadFonts();
      const converted = toElements(elements);
      const content = serializeAsJSON(converted, {}, {}, "local");

      // Fails if the path is taken. Folders are only made once that is known.
      try {
        await createDrawing(path, content);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === "not-found")) throw error;
        await ensureFolder(parentOf(path));
        await createDrawing(path, content);
      }
      await workspace.open(path);
      const isLabel = (element: object) => (element as { containerId?: string | null }).containerId;
      return { path, ids: converted.filter((element) => !isLabel(element)).map((element) => element.id) };
    }),

    screenshot_drawing: ({ path, elementIds }) => workspace.inTurn(async () => {
      const { elements, files, background } = await sceneOf(workspace, path);
      const shown = elementIds ? pick(elements, elementIds) : elements;
      if (shown.length === 0) throw new Error("There is nothing to show: the drawing is empty.");
      await loadFonts();
      const blob = await exportToBlob({
        elements: shown,
        files,
        appState: { exportBackground: true, viewBackgroundColor: background },
        mimeType: "image/png",
        exportPadding: 20,
        maxWidthOrHeight: MAX_PICTURE_SIDE,
      });
      return { png: await toBase64(blob) };
    }),
  };
}
