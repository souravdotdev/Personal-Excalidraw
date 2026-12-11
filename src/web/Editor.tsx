import { Excalidraw, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";
import { DRAWING_EXTENSION } from "../shared/protocol";
import { saveDrawing } from "./api";
import { createAutosave } from "./autosave";
import { IconSidebar, IconSidebarTrigger } from "./IconSidebar";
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

/** Tracks one open drawing and writes it back to its file. */
function createSession(drawing: OpenDrawing, onSaveState: (state: SaveState) => void) {
  let hash = drawing.hash;
  let scene: Scene;
  let seen: string | undefined;

  const autosave = createAutosave(async () => {
    ({ hash } = await saveDrawing(drawing.path, serializeAsJSON(...toFile(scene)), hash));
  }, (status, error) => onSaveState({ status, error }));

  return {
    hasUnsaved: autosave.hasUnsaved,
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

export function Editor({ drawing }: { drawing: OpenDrawing }) {
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });
  const [session] = useState(() => createSession(drawing, setSaveState));
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const name = drawing.path.split("/").pop()!.slice(0, -DRAWING_EXTENSION.length);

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
        autoFocus
        initialData={drawing.data}
        name={name}
        onChange={session.onChange}
        excalidrawAPI={setApi}
        renderTopRightUI={() => <IconSidebarTrigger />}
      >
        <IconSidebar api={api} />
      </Excalidraw>
      <SaveIndicator state={saveState} />
    </>
  );
}
