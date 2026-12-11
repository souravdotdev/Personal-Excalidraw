// Which drawing is open, and what is in the drawings folder.
import { loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import { useEffect, useRef, useState } from "react";
import type { TreeNode } from "../shared/protocol";
import { ApiError, createDrawing, readDrawing, readTree } from "./api";
import type { EditorHandle, OpenDrawing } from "./Editor";
import { drawingName, flatten } from "./paths";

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
  function inTurn(action: () => Promise<void>): Promise<void> {
    const result = queue.current.then(action);
    queue.current = result.catch(() => {});
    return result;
  }

  async function switchTo(path: string) {
    if (current.current.status === "open" && current.current.drawing.path === path) return;
    const next = await load(path);
    // Saved last, so nothing drawn while loading is left behind.
    try {
      await editor.current?.flush();
    } catch {
      const open = drawingName(pathOf(current.current)!);
      throw new Error(`Couldn't save "${open}", so it is still open.`);
    }
    show(next);
  }

  useEffect(() => {
    inTurn(async () => {
      const found = await readTree();
      show(await load(await startingPath(found)));
      await refresh();
    }).catch((error: Error) => show({ status: "error", message: error.message }));
  }, []);

  const actions: Actions = {
    open: (path) =>
      inTurn(async () => {
        await switchTo(path);
        await refresh();
      }),
  };

  return { tree, view, editor, actions };
}
