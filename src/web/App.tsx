import { useState } from "react";
import { ConflictNotice } from "./ConflictNotice";
import { Editor } from "./Editor";
import { ExportDialog } from "./ExportDialog";
import { FileBrowser } from "./FileBrowser";
import { useFileDrop } from "./fileDrop";
import { SidebarGlyph } from "./glyphs";
import { HistoryNotice } from "./HistoryView";
import { fileName } from "./paths";
import { useSidebar } from "./useSidebar";
import { QuickSwitcher, useSwitcherShortcut } from "./QuickSwitcher";
import { pathOf, useWorkspace } from "./workspace";

export function App() {
  const workspace = useWorkspace();
  const { tree, folder, view, editor, actions, conflict, dismissConflict, onConflict, viewOnly } = workspace;
  const [error, setError] = useState<string>();
  const [sidebarShown, setSidebarShown] = useSidebar();
  const [switcherShown, setSwitcherShown] = useState(false);

  useSwitcherShortcut(() => setSwitcherShown(true));
  /** The drawing the export dialog is open for. */
  const [exporting, setExporting] = useState<string>();

  useFileDrop((files) => {
    if (viewOnly) return;
    setError(undefined);
    actions.importFiles(files).catch((error: Error) => setError(error.message));
  });

  return (
    <div className="layout">
      <div className="sidebar-slot" data-shown={sidebarShown}>
        <FileBrowser
          tree={tree}
          folder={folder}
          openPath={pathOf(view)}
          actions={actions}
          viewOnly={viewOnly}
          shown={sidebarShown}
          onHide={() => setSidebarShown(false)}
          onSearch={() => setSwitcherShown(true)}
          onExport={setExporting}
        />
      </div>
      <main>
        {!sidebarShown && (
          <button className="sidebar-show" aria-label="Show sidebar" title="Show sidebar" onClick={() => setSidebarShown(true)}>
            <SidebarGlyph />
          </button>
        )}
        <div className="notices-top">
          {viewOnly && (
            <div className="notice">
              <span>You're editing in another tab, so this one is view-only.</span>
              <button onClick={workspace.useHere}>Use here</button>
            </div>
          )}
          {folder?.notice && (
            <div className="notice" role="status">
              <span>{folder.notice}</span>
              <button onClick={workspace.dismissFolderNotice}>Dismiss</button>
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
          <HistoryNotice viewOnly={viewOnly} />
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
            onExportToFolder={() => setExporting(view.drawing.path)}
            restore={{ into: actions.restoreVersion, asCopy: actions.restoreVersionAsCopy }}
          />
        )}
        {exporting && !viewOnly && (
          <ExportDialog path={exporting} actions={actions} onClose={() => setExporting(undefined)} />
        )}
      </main>
      {switcherShown && <QuickSwitcher onOpen={actions.open} onClose={() => setSwitcherShown(false)} />}
    </div>
  );
}
