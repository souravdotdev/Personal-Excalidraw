// Which drawing is open, and what is in the drawings folder.
import { loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import { useEffect, useRef, useState } from "react";
import { DRAWING_EXTENSION, type TreeNode } from "../shared/protocol";
import {
  ApiError,
  createDrawing,
  createFolder,
  move,
  moveToTrash,
  readDrawing,
  readTree,
  restoreFromTrash,
} from "./api";
import type { EditorHandle, OpenDrawing } from "./Editor";
import { drawingName, fileName, flatten, isWithin, join, parentOf } from "./paths";

/** Opened when there is nothing else to open. */
const DEFAULT_DRAWING = "Untitled.excalidraw";

/** Where the browser remembers the open drawing, to return to it on reload. */
const REMEMBERED = "open-drawing";

export type View =
  | { status: "loading" }
  /** `key` tells one opening of a drawing from the next; renaming keeps it. */
  | { status: "open"; key: number; drawing: OpenDrawing }
  | { status: "error"; path?: string; message: string };

export const pathOf = (view: View) =>
  view.status === "open" ? view.drawing.path : view.status === "error" ? view.path : undefined;

/** What the user can do with the drawings folder. Each rejects with the reason it failed. */
export interface Actions {
  /** Switches to a drawing, once the open one is saved. */
  open(path: string): Promise<void>;
  /** Creates an empty drawing in `folder` ("" for the top level) and opens it. */
  createDrawing(folder: string, name: string): Promise<void>;
  createFolder(folder: string, name: string): Promise<void>;
  rename(node: TreeNode, name: string): Promise<void>;
  /** Moves a drawing or folder into `folder`. */
  moveInto(path: string, folder: string): Promise<void>;
  /** Sends a drawing or folder to the trash. If the open drawing goes too, another is opened. */
  moveToTrash(path: string): Promise<void>;
  /** Puts an item from the trash back, and returns where it ended up. */
  restore(id: string): Promise<string>;
}

/** A name the user typed, as a file or folder name. */
function checkName(typed: string): string {
  const name = typed.trim();
  if (name === "" || name.includes("/") || name.startsWith(".")) {
    throw new Error('A name can\'t be empty, contain "/" or start with a dot.');
  }
  return name;
}

const emptyDrawing = () => serializeAsJSON([], {}, {}, "local");

let openings = 0;

async function load(path: string): Promise<View> {
  try {
    const { content, hash } = await readDrawing(path);
    const data = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
    return { status: "open", key: ++openings, drawing: { path, hash, data } };
  } catch (error) {
    return { status: "error", path, message: (error as Error).message };
  }
}

/** The drawing to show on start-up: the one from last time if it's still there. */
async function startingPath(tree: TreeNode[]): Promise<string> {
  const drawings = flatten(tree).filter((node) => node.type === "drawing").map((node) => node.path);
  const preferred = [localStorage.getItem(REMEMBERED), DEFAULT_DRAWING];
  const found = preferred.find((path) => path !== null && drawings.includes(path)) ?? drawings[0];
  if (found) return found;
  try {
    await createDrawing(DEFAULT_DRAWING, emptyDrawing());
  } catch (error) {
    // Another tab created it first.
    if (!(error instanceof ApiError && error.code === "exists")) throw error;
  }
  return DEFAULT_DRAWING;
}

export function useWorkspace() {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [view, setView] = useState<View>({ status: "loading" });
  const editor = useRef<EditorHandle>(null);
  /** The view as of now, for actions that run after waiting their turn. */
  const current = useRef(view);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  function show(next: View) {
    current.current = next;
    setView(next);
    const path = pathOf(next);
    if (path) localStorage.setItem(REMEMBERED, path);
  }

  const refresh = async () => setTree(await readTree());

  /** Runs actions one at a time, so that two quick clicks can't interleave. */
  function inTurn<T>(action: () => Promise<T>): Promise<T> {
    const result = queue.current.then(action);
    queue.current = result.catch(() => {});
    return result;
  }

  /** Resolves once the open drawing is on disk. `otherwise` says what didn't happen. */
  async function saveOpen(otherwise: string) {
    try {
      await editor.current?.flush();
    } catch {
      const open = drawingName(pathOf(current.current)!);
      throw new Error(`Couldn't save "${open}", so ${otherwise}.`);
    }
  }

  async function switchTo(path: string) {
    if (current.current.status === "open" && current.current.drawing.path === path) return;
    const next = await load(path);
    // Saved last, so nothing drawn while loading is left behind.
    await saveOpen("it is still open");
    show(next);
  }

  async function trash(path: string) {
    const open = pathOf(current.current);
    if (open === undefined || !isWithin(open, path)) return moveToTrash(path);

    // So that the trash gets the latest version.
    await saveOpen("nothing was moved to the trash");
    // Closed before the file goes, so that autosave can't follow it.
    show({ status: "loading" });
    try {
      await moveToTrash(path);
    } finally {
      // If that failed, this opens the same drawing again.
      show(await load(await startingPath(await readTree())));
    }
  }

  /** Renames or moves `from` to `to`, taking the open drawing along if it's affected. */
  async function relocate(from: string, to: string) {
    const view = current.current;
    const open = pathOf(view);
    if (open === undefined || !isWithin(open, from)) return move(from, to);

    const path = to + open.slice(from.length);
    if (view.status === "open") {
      await editor.current!.relocate(async () => {
        await move(from, to);
        return path;
      });
      show({ ...view, drawing: { ...view.drawing, path } });
    } else if (view.status === "error") {
      await move(from, to);
      show({ ...view, path });
    }
  }

  useEffect(() => {
    inTurn(async () => {
      const found = await readTree();
      show(await load(await startingPath(found)));
      await refresh();
    }).catch((error: Error) => show({ status: "error", message: error.message }));
  }, []);

  /** Runs an action in turn, then shows what is on disk now, even if it failed. */
  const andRefresh = <T,>(action: () => Promise<T>) => inTurn(() => action().finally(refresh));

  const actions: Actions = {
    open: (path) => andRefresh(() => switchTo(path)),
    createDrawing: (folder, name) =>
      andRefresh(async () => {
        const path = join(folder, checkName(name) + DRAWING_EXTENSION);
        await createDrawing(path, emptyDrawing());
        await switchTo(path);
      }),
    createFolder: (folder, name) => andRefresh(async () => createFolder(join(folder, checkName(name)))),
    rename: (node, name) =>
      andRefresh(async () => {
        const extension = node.type === "drawing" ? DRAWING_EXTENSION : "";
        await relocate(node.path, join(parentOf(node.path), checkName(name) + extension));
      }),
    moveInto: (path, folder) => andRefresh(() => relocate(path, join(folder, fileName(path)))),
    moveToTrash: (path) => andRefresh(() => trash(path)),
    restore: (id) => andRefresh(() => restoreFromTrash(id)),
  };

  return { tree, view, editor, actions };
}
