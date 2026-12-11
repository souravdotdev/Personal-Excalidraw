import { useState } from "react";
import { ConflictNotice } from "./ConflictNotice";
import { Editor } from "./Editor";
import { FileBrowser } from "./FileBrowser";
import { useFileDrop } from "./fileDrop";
import { fileName } from "./paths";
import { pathOf, useWorkspace } from "./workspace";

export function App() {
  const workspace = useWorkspace();
  const { tree, view, editor, actions, conflict, dismissConflict, onConflict, viewOnly } = workspace;
  const [error, setError] = useState<string>();

  useFileDrop((files) => {
    if (viewOnly) return;
    setError(undefined);
    actions.importFiles(files).catch((error: Error) => setError(error.message));
  });

  return (
    <div className="layout">
      <FileBrowser tree={tree} openPath={pathOf(view)} actions={actions} viewOnly={viewOnly} />
      <main>
        <div className="notices-top">
          {viewOnly && (
            <div className="notice">
              <span>You're editing in another tab, so this one is view-only.</span>
              <button onClick={workspace.useHere}>Use here</button>
            </div>
          )}
          {conflict && (
            <ConflictNotice
              conflict={conflict}
              onOpenCopy={() => {
                dismissConflict();
                actions.open(conflict.copy).catch((error: Error) => setError(error.message));
              }}
              onDismiss={dismissConflict}
            />
          )}
          {error && (
            <div className="notice" role="alert">
              <span>{error}</span>
              <button onClick={() => setError(undefined)}>Dismiss</button>
            </div>
          )}
        </div>
        {view.status === "loading" && <div className="message">Opening…</div>}
        {/* Without an editor there is nothing to autosave, so the file stays as it is. */}
        {view.status === "error" && (
          <div className="message" role="alert">
            <h1>Couldn't open {view.path ? fileName(view.path) : "your drawings"}</h1>
            <p>{view.message}</p>
            <p>The file has not been changed.</p>
          </div>
        )}
        {view.status === "open" && (
          <Editor
            key={view.key}
            ref={editor}
            drawing={view.drawing}
            viewOnly={viewOnly}
            mayEdit={workspace.mayEdit}
            onSaveAgain={actions.saveAgain}
            onConflict={onConflict}
            onDiscard={() => actions.discardChanges().catch((error: Error) => setError(error.message))}
          />
        )}
      </main>
    </div>
  );
}
