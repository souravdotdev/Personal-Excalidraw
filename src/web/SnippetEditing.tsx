// The two ways into editing a Snippet that is in the drawing: an Edit button
// above it when it is selected, and double-clicking it.
import { getCommonBounds, sceneCoordsToViewportCoords, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";
import { snippetOf, type Snippet } from "../shared/snippet";
import { saveFromDrawing } from "./savedSnippets";

/** The snippet to offer editing for: the only thing selected, and left alone for now. */
function selectedSnippet(elements: readonly ExcalidrawElement[], appState: AppState) {
  const ids = Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]);
  if (ids.length !== 1) return undefined;
  const element = elements.find((candidate) => candidate.id === ids[0] && !candidate.isDeleted);
  const snippet = snippetOf(element);
  return element && snippet ? { element, snippet } : undefined;
}

/** True while the user is busy with the selection in some other way. */
const occupied = (appState: AppState) =>
  appState.viewModeEnabled ||
  appState.isCropping ||
  appState.croppingElementId !== null ||
  appState.selectedElementsAreBeingDragged ||
  appState.resizingElement !== null ||
  appState.isRotating ||
  appState.editingTextElement !== null ||
  appState.newElement !== null ||
  appState.openDialog !== null;

/** Room between the snippet and the button. */
const GAP = 10;

interface Props {
  api: ExcalidrawImperativeAPI;
  onEdit: (id: string, snippet: Snippet) => void;
}

export function SnippetEditTriggers({ api, onEdit }: Props) {
  /** Where the button goes, relative to the editor, and what it edits. */
  const [button, setButton] = useState<{ id: string; left: number; top: number }>();

  useEffect(() => {
    let last = "";
    const update = (elements: readonly ExcalidrawElement[], appState: AppState) => {
      const found = occupied(appState) ? undefined : selectedSnippet(elements, appState);
      let next: typeof button;
      if (found) {
        const [left, top, right] = getCommonBounds([found.element]);
        const { x, y } = sceneCoordsToViewportCoords({ sceneX: (left + right) / 2, sceneY: top }, appState);
        next = { id: found.element.id, left: x - appState.offsetLeft, top: Math.max(y - appState.offsetTop - GAP, 44) };
      }
      // The editor reports every change, including each frame of a scroll.
      const key = JSON.stringify(next ?? null);
      if (key !== last) {
        last = key;
        setButton(next);
      }
    };
    update(api.getSceneElements(), api.getAppState());
    return api.onChange(update);
  }, [api]);

  useEffect(() => {
    // Ahead of the editor, which would start cropping the picture.
    const listener = (event: MouseEvent) => {
      if (!(event.target instanceof HTMLCanvasElement) || !event.target.closest(".excalidraw")) return;
      const appState = api.getAppState();
      const found = occupied(appState) ? undefined : selectedSnippet(api.getSceneElements(), appState);
      if (!found) return;
      const { x, y } = viewportCoordsToSceneCoords(event, appState);
      const [left, top, right, bottom] = getCommonBounds([found.element]);
      if (x < left || x > right || y < top || y > bottom) return;
      event.stopPropagation();
      event.preventDefault();
      onEdit(found.element.id, found.snippet);
    };
    window.addEventListener("dblclick", listener, { capture: true });
    return () => window.removeEventListener("dblclick", listener, { capture: true });
  }, [api, onEdit]);

  if (!button) return null;
  const selected = () => selectedSnippet(api.getSceneElements(), api.getAppState());
  return (
    <div className="snippet-tools" style={{ left: button.left, top: button.top }}>
      <button
        className="snippet-tool"
        aria-label="Edit snippet"
        onClick={() => {
          const found = selected();
          if (found) onEdit(found.element.id, found.snippet);
        }}
      >
        Edit
      </button>
      <button
        className="snippet-tool"
        onClick={() => {
          const found = selected();
          if (!found) return;
          saveFromDrawing(found.snippet).then(
            (saved) => api.setToast({ message: `Saved “${saved.name}” to Snippets.`, duration: 2500 }),
            (error: Error) => api.setToast({ message: `Couldn't save it to Snippets. ${error.message}` }),
          );
        }}
      >
        Save to Snippets
      </button>
    </div>
  );
}
