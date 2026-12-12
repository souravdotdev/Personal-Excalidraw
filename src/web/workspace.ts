// Which drawing is open, and what is in the drawings folder.
import { loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isPlainName, PLAIN_NAME_RULE } from "../shared/names";
import { DRAWING_EXTENSION, type DrawingsFolder, type ExportedFile, type TreeNode, type Version } from "../shared/protocol";
import {
  ApiError,
  createDrawing,
  createFolder,
  duplicateDrawing,
  keepVersion,
  move,
  moveToTrash,
  readDrawing,
  readDrawingsFolder,
  readHash,
  readTree,
  readVersion,
  restoreFromTrash,
  saveDrawing,
  selectDrawingsFolder,
  writeExports,
} from "./api";
import { connectBridge } from "./bridgeClient";
import { createClaudeRequests } from "./claudeRequests";
import type { EditorHandle, OpenDrawing } from "./Editor";
import { renderExports, type ExportOptions } from "./exportFiles";
import { toDrawing } from "./fileDrop";
import { drawingName, fileName, flatten, isWithin, join, parentOf } from "./paths";

/** Opened when there is nothing else to open. */
const DEFAULT_DRAWING = "Untitled.excalidraw";

/**
 * How often the drawings folder is checked for changes made outside the app.
 * Polled, because file events through Docker on macOS are unreliable.
 */
const POLL_MS = 2000;

/** Where the browser remembers the open drawing, to return to it on reload. */
const LAST_OPENED_KEY = "open-drawing";

export type View =
  | { status: "loading" }
  /** `key` tells one opening of a drawing from the next; renaming keeps it. */
  | { status: "open"; key: number; drawing: OpenDrawing }
  | { status: "error"; path?: string; message: string };

/** The drawing at `path` changed on disk, and the unsaved version was kept as `copy`. */
export interface Conflict {
  path: string;
  copy: string;
}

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
  /** Copies a drawing next to the original, as "Name copy" or the next free name. */
  duplicate(path: string): Promise<void>;
  /** Writes the open drawing again after its file was removed. */
  saveAgain(): Promise<void>;
  /** Throws away the open drawing's unsaved changes and shows what is on disk. */
  discardChanges(): Promise<void>;
  /** Adds each file as a new drawing next to the open one, and opens the last. */
  importFiles(files: File[]): Promise<void>;
  /** Sends a drawing or folder to the trash. If the open drawing goes too, another is opened. */
  moveToTrash(path: string): Promise<void>;
  /** Puts an item from the trash back, and returns where it ended up. */
  restore(id: string): Promise<string>;
  /** Keeps drawings in another folder, once the open drawing is saved. */
  chooseFolder(path: string): Promise<void>;
  /**
   * Writes the drawing's exports beside it, once it is saved if it's the open
   * one. Files of the same name are only replaced if `replace` is true.
   */
  exportDrawing(path: string, options: ExportOptions, replace: boolean): Promise<ExportedFile[]>;
  /**
   * Puts a Version back into the open drawing `path`, as one undo step, once
   * what it shows now is kept in the history.
   */
  restoreVersion(path: string, version: Version): Promise<void>;
  /** Makes a new drawing of a Version, "Name (restored <date>)" beside the original, and opens it. */
  restoreVersionAsCopy(path: string, version: Version): Promise<void>;
}

/** A name the user typed, as a file or folder name. */
function checkName(typed: string): string {
  const name = typed.trim();
  if (!isPlainName(name)) throw new Error(PLAIN_NAME_RULE);
  return name;
}

const emptyDrawing = () => serializeAsJSON([], {}, {}, "local");

/** Creates a drawing called `name`, or "name 2" and so on if that is taken. */
async function createUnderFreeName(folder: string, name: string, content: string) {
  for (let number = 1; ; number++) {
    const path = join(folder, (number === 1 ? name : `${name} ${number}`) + DRAWING_EXTENSION);
    try {
      const { hash } = await createDrawing(path, content);
      return { path, hash };
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "exists")) throw error;
    }
  }
}

/** What to call the drawing made from a file: "Plan.excalidraw.png" gives "Plan". */
const nameFor = (file: File) =>
  file.name.replace(/(\.excalidraw)?(\.(png|svg|json))?$/i, "").replace(/^[.\s]+/, "") || "Imported";

/** A time, in a form that can go in a file name: "2026-01-31 14.05.09", or "2026-01-31 14.05" without seconds. */
function timestamp(now = new Date(), seconds = true): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const time = `${two(now.getHours())}.${two(now.getMinutes())}`;
  return `${date} ${time}${seconds ? `.${two(now.getSeconds())}` : ""}`;
}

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
  const preferred = [localStorage.getItem(LAST_OPENED_KEY), DEFAULT_DRAWING];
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
  const [conflict, setConflict] = useState<Conflict>();
  /** The folder drawings are kept in; undefined until the server says. */
  const [folder, setFolder] = useState<DrawingsFolder>();
  /** Its path as this tab has loaded the tree from it. */
  const folderPath = useRef<string>(undefined);
  /** Whether this tab is the one that may edit; undefined until the server says. */
  const [active, setActive] = useState<boolean>();
  /** False once this tab has handed over: from then on, changes aren't saved. */
  const mayEdit = useRef(true);
  const bridge = useRef<ReturnType<typeof connectBridge>>(null);
  const editor = useRef<EditorHandle>(null);
  /** The view as of now, for actions that run after waiting their turn. */
  const current = useRef(view);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  function show(next: View) {
    current.current = next;
    setView(next);
    const path = pathOf(next);
    if (path) localStorage.setItem(LAST_OPENED_KEY, path);
  }

  async function refresh() {
    const next = await readTree();
    // Usually nothing has changed, and then nothing needs to be drawn again.
    setTree((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
  }

  /** Runs actions one at a time, so that two quick clicks can't interleave. */
  function inTurn<T>(action: () => Promise<T>): Promise<T> {
    const result = queue.current.then(action);
    queue.current = result.catch(() => {});
    return result;
  }

  /**
   * The open drawing changed on disk while it had unsaved changes. Saves those
   * as a copy next to it, then shows what is on disk.
   */
  async function keepBoth() {
    const view = current.current;
    const open = editor.current;
    if (view.status !== "open" || !open) return;
    const { path } = view.drawing;

    let content = open.content();
    const name = `${drawingName(path)} (conflict ${timestamp()})`;
    let copy = await createUnderFreeName(parentOf(path), name, content);
    const next = await load(path);
    // Whatever was drawn meanwhile goes into the copy too.
    while (open.content() !== content) {
      content = open.content();
      copy = { ...copy, ...(await saveDrawing(copy.path, content, copy.hash)) };
    }
    show(next);
    setConflict({ path, copy: copy.path });
  }

  function onConflict(reporter: EditorHandle) {
    inTurn(async () => {
      // It may have been dealt with while this waited its turn.
      if (editor.current !== reporter || !reporter.conflicted()) return;
      await keepBoth();
      await refresh();
    })
      // The save is retried, which brings us back here.
      .catch((error) => console.error("Couldn't keep both versions", error));
  }

  /** Resolves once the open drawing is on disk. `otherwise` says what didn't happen. */
  async function saveOpen(otherwise: string) {
    try {
      await editor.current?.flush().catch((error) => {
        if (!editor.current?.conflicted()) throw error;
        return keepBoth();
      });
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

  async function discard() {
    const path = pathOf(current.current);
    const found = await readTree();
    const stillThere = flatten(found).some((node) => node.path === path);
    // Closed first, so that autosave can't write what is being thrown away.
    show({ status: "loading" });
    show(await load(stillThere ? path! : await startingPath(found)));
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

  /** Switches to the drawings folder the server uses now. */
  async function arriveIn(next: DrawingsFolder) {
    folderPath.current = next.path;
    setFolder(next);
    const found = await readTree();
    setTree(found);
    show(await load(await startingPath(found)));
  }

  /** The server uses another folder, which another tab chose. */
  async function followFolder(path: string) {
    // Our own choice comes back here too.
    if (path === folderPath.current) return;
    // Switching away from changes that aren't saved would lose them.
    if (editor.current?.hasUnsaved()) {
      return setFolder((last) => last && { ...last, notice: "The drawings folder was changed elsewhere. Save or discard your changes here, then reload." });
    }
    show({ status: "loading" });
    await arriveIn(await readDrawingsFolder());
  }

  /** This tab has become the one that edits. */
  async function takeOver() {
    const view = current.current;
    const wasViewOnly = !mayEdit.current;
    mayEdit.current = true;
    if (view.status === "loading") {
      // The first time. Loaded only now, after any other tab has saved.
      const inUse = await readDrawingsFolder();
      folderPath.current = inUse.path;
      setFolder(inUse);
      const next = await load(await startingPath(await readTree()));
      setActive(true);
      show(next);
      return refresh();
    }
    // What is on screen may be out of date. Unsaved changes are kept, though.
    if (wasViewOnly && view.status === "open" && !editor.current?.hasUnsaved()) {
      const found = await readTree();
      const stillThere = flatten(found).some((node) => node.path === view.drawing.path);
      show(await load(stillThere ? view.drawing.path : await startingPath(found)));
    }
    setActive(true);
  }

  /** Another tab is taking over: save what there is, then stop editing. */
  async function release() {
    // Drawn at once, so that nothing more can be changed while saving.
    flushSync(() => setActive(false));
    // If it can't be saved, it keeps trying and the user is offered a way out.
    await saveOpen("").catch(() => {});
    mayEdit.current = false;
    return null;
  }

  /** Claude's requests. Each runs in its turn, then shows what is on disk now. */
  const claude = createClaudeRequests({
    editor: () => editor.current,
    openPath: () => (current.current.status === "open" ? current.current.drawing.path : undefined),
    loading: () => current.current.status === "loading",
    open: switchTo,
    inTurn: (request) => inTurn(() => request().finally(refresh)),
  });

  useEffect(() => {
    const connection = connectBridge({
      onFolder: (path) => void inTurn(() => followFolder(path)).catch((error: Error) => show({ status: "error", message: error.message })),
      onActive: () =>
        void inTurn(takeOver).catch((error: Error) => {
          setActive(true);
          show({ status: "error", message: error.message });
        }),
      handlers: {
        release: () => inTurn(release),
        ...claude,
      },
    });
    bridge.current = connection;
    return connection.close;
  }, []);

  /** Brings what is shown in line with the file, in case it changed outside the app. */
  async function followFile() {
    const view = current.current;
    if (view.status === "error" && view.path) {
      const next = await load(view.path);
      if (next.status === "open") show(next);
      return;
    }
    const open = editor.current;
    if (view.status !== "open" || !open) return;

    let onDisk: string | undefined;
    try {
      onDisk = await readHash(view.drawing.path);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 404) return open.setRemoved(true);
      // 422: there is a file, but not one that can be loaded.
      if (error.status !== 422) throw error;
    }
    open.setRemoved(false);

    // Unsaved changes are never replaced here: saving them finds the file
    // changed, and then both versions are kept.
    const differs = (hash: string) => hash !== open.hash() && !open.hasUnsaved();
    if (onDisk === undefined || !differs(onDisk)) return;
    const next = await load(view.drawing.path);
    // Asked again: something may have been drawn or saved while it loaded.
    if (next.status === "open" && differs(next.drawing.hash)) show(next);
  }

  useEffect(() => {
    let timer: number;
    let stopped = false;
    function poll() {
      // In turn, so it never sees an action of our own half done.
      inTurn(async () => {
        await refresh();
        await followFile();
      })
        // The server may be restarting; the next poll tries again.
        .catch(() => {})
        .finally(() => {
          if (!stopped) timer = window.setTimeout(poll, POLL_MS);
        });
    }
    timer = window.setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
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
    duplicate: (path) =>
      andRefresh(async () => {
        // So that the copy has what is on screen.
        if (pathOf(current.current) === path) await saveOpen("it wasn't duplicated");
        await duplicateDrawing(path);
      }),
    saveAgain: () => andRefresh(async () => editor.current?.saveAgain()),
    discardChanges: () => andRefresh(discard),
    importFiles: (files) =>
      andRefresh(async () => {
        const folder = parentOf(pathOf(current.current) ?? "");
        const failures: string[] = [];
        let imported: string | undefined;
        for (const file of files) {
          try {
            ({ path: imported } = await createUnderFreeName(folder, nameFor(file), await toDrawing(file)));
          } catch (error) {
            failures.push(`Couldn't import ${file.name}. ${(error as Error).message}`);
          }
        }
        if (imported) await switchTo(imported);
        if (failures.length > 0) throw new Error(failures.join(" "));
      }),
    moveToTrash: (path) => andRefresh(() => trash(path)),
    restore: (id) => andRefresh(() => restoreFromTrash(id)),
    chooseFolder: (path) =>
      andRefresh(async () => {
        if (path === folderPath.current) return;
        await saveOpen("the folder wasn't changed");
        // Closed first, so that autosave can't write into the new folder.
        show({ status: "loading" });
        try {
          const next = await selectDrawingsFolder(path);
          await arriveIn(next);
        } finally {
          // If the switch failed, this opens the same drawing again.
          if (current.current.status === "loading") show(await load(await startingPath(await readTree())));
        }
      }),
    exportDrawing: (path, options, replace) =>
      inTurn(async () => {
        // So that the files match what is on screen.
        if (pathOf(current.current) === path) await saveOpen("nothing was exported");
        const { content } = await readDrawing(path);
        return writeExports(path, await renderExports(content, options), replace);
      }),
    restoreVersion: (path, version) =>
      inTurn(async () => {
        const open = editor.current;
        if (pathOf(current.current) !== path || !open) throw new Error("The drawing isn't open any more.");
        const content = await readVersion(path, version.id);
        // On disk and then in the history, so that restoring can't lose it.
        await saveOpen("the version wasn't restored");
        await keepVersion();
        await open.showVersion(content);
      }),
    restoreVersionAsCopy: (path, version) =>
      andRefresh(async () => {
        const content = await readVersion(path, version.id);
        const name = `${drawingName(path)} (restored ${timestamp(new Date(version.date), false)})`;
        const copy = await createUnderFreeName(parentOf(path), name, content);
        await switchTo(copy.path);
      }),
  };

  return {
    tree,
    view,
    folder,
    dismissFolderNotice: () => setFolder((last) => last && { ...last, notice: undefined }),
    editor,
    actions,
    conflict,
    dismissConflict: () => setConflict(undefined),
    onConflict,
    /** Another tab is the one editing. */
    viewOnly: active === false,
    useHere: () => bridge.current?.claim(),
    mayEdit: () => mayEdit.current,
  };
}
