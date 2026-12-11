// What the tab does when Claude asks for a drawing to be made, looked at or
// (soon) changed. Each request runs in its turn, like the user's own actions.
import { convertToExcalidrawElements, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ElementSpec } from "../shared/protocol";
import { ApiError, createDrawing, ensureFolder } from "./api";
import type { TabHandlers } from "./bridgeClient";
import type { EditorHandle } from "./Editor";
import { parentOf } from "./paths";

/** What these requests need from the workspace. */
export interface ClaudeWorkspace {
  /** The open editor, if a drawing is open. */
  editor(): EditorHandle | null;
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

type ClaudeHandlers = Pick<TabHandlers, "create_drawing" | "screenshot_drawing">;

export function createClaudeRequests(workspace: ClaudeWorkspace): ClaudeHandlers {
  return {
    create_drawing: ({ path, elements }) => workspace.inTurn(async () => {
      assertNotBusy(workspace);
      checkIds(elements);
      await loadFonts();
      const converted = convertToExcalidrawElements(elements.map(toSkeleton), { regenerateIds: false });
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

    screenshot_drawing: () => Promise.reject(new Error("Screenshots aren't available yet.")),
  };
}
