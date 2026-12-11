import { useState } from "react";
import { Editor } from "./Editor";
import { FileBrowser } from "./FileBrowser";
import { useFileDrop } from "./fileDrop";
import { fileName } from "./paths";
import { pathOf, useWorkspace } from "./workspace";

export function App() {
  const { tree, view, editor, actions } = useWorkspace();
  const [importError, setImportError] = useState<string>();

  useFileDrop((files) => {
    setImportError(undefined);
    actions.importFiles(files).catch((error: Error) => setImportError(error.message));
  });

  return (
    <div className="layout">
      <FileBrowser tree={tree} openPath={pathOf(view)} actions={actions} />
      <main>
        {importError && (
          <div className="notice notice-top" role="alert">
            <span>{importError}</span>
            <button onClick={() => setImportError(undefined)}>Dismiss</button>
          </div>
        )}
        {view.status === "loading" && <div className="message">Opening…</div>}
        {/* Without an editor there is nothing to autosave, so the file stays as it is. */}
        {view.status === "error" && (
          <div className="message" role="alert">
            <h1>Couldn't open {view.path ? fileName(view.path) : "your drawings"}</h1>
            <p>{view.message}</p>
            <p>The file has not been changed.</p>
          </div>
        )}
        {view.status === "open" && <Editor key={view.key} ref={editor} drawing={view.drawing} onSaveAgain={actions.saveAgain} />}
      </main>
    </div>
  );
}
