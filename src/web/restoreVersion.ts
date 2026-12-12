// Putting an earlier Version of a drawing back into the open editor.
import { bumpVersion, CaptureUpdateAction, loadFromBlob, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { keepColours } from "./snippets";

/**
 * Replaces what the editor shows with the drawing `content`, as one undo
 * step. Autosave then saves it like any edit.
 */
export async function showVersion(api: ExcalidrawImperativeAPI, content: string) {
  const { elements, appState, files } = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
  const now = api.getSceneElementsIncludingDeleted();
  const versionOf = new Map(now.map((element) => [element.id, element.version]));

  // Each newer than the element it replaces, so the editor (and autosave) see it changed.
  const restored = elements.map((element) =>
    bumpVersion({ ...element } as ExcalidrawElement, Math.max(element.version, versionOf.get(element.id) ?? 0)),
  );
  const ids = new Set(restored.map((element) => element.id));
  // What isn't in the version goes, but stays in the scene so that undo brings it back.
  const gone = now
    .filter((element) => !ids.has(element.id))
    .map((element) => (element.isDeleted ? element : newElementWith(element, { isDeleted: true })));

  // Before the elements point at them, so that no picture shows as missing.
  if (files) api.addFiles(Object.values(keepColours(elements, files)));
  api.updateScene({
    elements: [...restored, ...gone],
    appState: { viewBackgroundColor: appState.viewBackgroundColor, selectedElementIds: {}, selectedGroupIds: {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}
