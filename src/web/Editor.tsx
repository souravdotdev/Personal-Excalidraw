import { Excalidraw, serializeAsJSON, useHandleLibrary } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { saveDrawing } from "./api";
import { createAutosave } from "./autosave";
import { IconSidebar, IconSidebarTrigger } from "./IconSidebar";
import { library } from "./library";
import { LocalMainMenu, localOnlyProps } from "./localOnly";
import { drawingName } from "./paths";
import { SaveIndicator, type SaveState } from "./SaveIndicator";

export interface OpenDrawing {
  path: string;
  /** Content hash of the file as loaded. */
  hash: string;
  data: ImportedDataState;
}

type Scene = Parameters<NonNullable<ExcalidrawProps["onChange"]>>;

/**
 * Changes exactly when something that goes into the file changes: elements,
 * the images they use, or canvas settings. Selecting, scrolling and zooming
 * leave it alone.
 */
function fingerprint(...[elements, appState, files]: Scene): string {
  const parts: unknown[] = [
    appState.viewBackgroundColor,
    appState.gridModeEnabled,
    appState.gridSize,
    appState.gridStep,
  ];
  for (const element of elements) {
    if (element.isDeleted) continue;
    parts.push(element.id, element.version, element.versionNonce);
    if (element.type === "image" && element.fileId) parts.push(element.fileId in files);
  }
  return parts.join();
}

/** What the rest of the app can ask of the open editor. */
export interface EditorHandle {
  /** Resolves once every change is on disk; rejects if it can't be saved. */
  flush(): Promise<void>;
  /**
   * Renames or moves the open file. `move` does it and returns the new path;
   * saving waits meanwhile and continues there.
   */
  relocate(move: () => Promise<string>): Promise<void>;
}

/** Tracks one open drawing and writes it back to its file. */
function createSession(drawing: OpenDrawing, onSaveState: (state: SaveState) => void) {
  let path = drawing.path;
  let hash = drawing.hash;
  let scene: Scene;
  let seen: string | undefined;

  const autosave = createAutosave(async () => {
    ({ hash } = await saveDrawing(path, serializeAsJSON(...toFile(scene)), hash));
  }, (status, error) => onSaveState({ status, error }));

  return {
    hasUnsaved: autosave.hasUnsaved,
    flush: autosave.flush,
    stop: autosave.stop,
    relocate: (move: () => Promise<string>) =>
      autosave.hold(async () => {
        path = await move();
      }),
    onChange(...next: Scene) {
      scene = next;
      const print = fingerprint(...next);
      // The first call is the drawing as loaded, which is already on disk.
      const changed = seen !== undefined && print !== seen;
      seen = print;
      if (changed) autosave.changed();
    },
  };
}

const toFile = ([elements, appState, files]: Scene) => [elements, appState, files, "local"] as const;

/** Edits one drawing. Give it a new `key` to open another. */
export function Editor({ drawing, ref }: { drawing: OpenDrawing; ref?: Ref<EditorHandle> }) {
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });
  const [session] = useState(() => createSession(drawing, setSaveState));
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const name = drawingName(drawing.path);

  useImperativeHandle(ref, () => session, [session]);
  useEffect(() => session.stop, [session]);
  useHandleLibrary({ excalidrawAPI: api, ...library });

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (session.hasUnsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [session]);

  return (
    <>
      <Excalidraw
        {...localOnlyProps}
        autoFocus
        initialData={drawing.data}
        name={name}
        onChange={session.onChange}
        excalidrawAPI={setApi}
        renderTopRightUI={() => <IconSidebarTrigger />}
      >
        <LocalMainMenu />
        <IconSidebar api={api} />
      </Excalidraw>
      <SaveIndicator state={saveState} />
    </>
  );
}
