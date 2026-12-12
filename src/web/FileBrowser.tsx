import { useState, type DragEvent } from "react";
import type { DrawingsFolder, TreeNode } from "../shared/protocol";
import { FolderButton } from "./FolderPicker";
import { MoveForm, NameForm } from "./forms";
import { ChevronGlyph, DotsGlyph, DrawingGlyph, FolderGlyph, FolderPlusGlyph, PlusGlyph, SearchGlyph, SidebarGlyph } from "./glyphs";
import { flatten, isWithin, parentOf } from "./paths";
import { TrashButton } from "./TrashView";
import type { Actions } from "./workspace";

interface Props {
  tree: TreeNode[];
  /** Where the drawings are kept. */
  folder: DrawingsFolder | undefined;
  /** The drawing being shown. */
  openPath: string | undefined;
  actions: Actions;
  /** Drawings can be looked at, but nothing can be changed. */
  viewOnly: boolean;
  /** Whether the sidebar is showing; when not, nothing in it can be reached. */
  shown: boolean;
  onHide: () => void;
  /** Opens the quick switcher. */
  onSearch: () => void;
  /** Opens the export dialog for a drawing. */
  onExport: (path: string) => void;
}

/** What is showing under an entry, or under the toolbar when `path` is "". */
interface Panel {
  path: string;
  mode: "menu" | "new-drawing" | "new-folder" | "rename" | "move";
}

const MENU: { label: string; mode: Panel["mode"]; foldersOnly?: boolean }[] = [
  { label: "New drawing", mode: "new-drawing", foldersOnly: true },
  { label: "New folder", mode: "new-folder", foldersOnly: true },
  { label: "Rename", mode: "rename" },
  { label: "Move", mode: "move" },
];

/** The sidebar: the drawings folder as a tree. */
export function FileBrowser({ tree, folder, openPath, actions, viewOnly, shown, onHide, onSearch, onExport }: Props) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [panel, setPanel] = useState<Panel>();
  const [error, setError] = useState<string>();
  /** What is being dragged. */
  const [dragged, setDragged] = useState<string>();
  /** The folder a drop would go into now, highlighted; "" is the top level. */
  const [target, setTarget] = useState<string>();

  /** Whether what is being dragged can be dropped into `folder` ("" for the top level). */
  const accepts = (folder: string | undefined): folder is string =>
    dragged !== undefined && folder !== undefined && folder !== parentOf(dragged) && !isWithin(folder, dragged);

  /** Lets a drop into `folder` happen, if it's allowed; `undefined` is nowhere. */
  function dragOver(event: DragEvent, folder: string | undefined) {
    event.stopPropagation();
    const allowed = accepts(folder);
    setTarget(allowed ? folder : undefined);
    if (!allowed) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function endDrag() {
    setDragged(undefined);
    setTarget(undefined);
  }

  /** Moves what is being dragged into `folder` ("" for the top level). */
  function drop(event: DragEvent, folder: string) {
    event.stopPropagation();
    event.preventDefault();
    const path = dragged;
    endDrag();
    if (path === undefined || !accepts(folder)) return;
    void perform(() => actions.moveInto(path, folder));
  }

  async function perform(action: () => Promise<void>) {
    setError(undefined);
    try {
      await action();
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    }
  }

  /** Runs what a form asked for, keeping the form up if it fails. */
  async function submit(action: () => Promise<void>) {
    if (await perform(action)) setPanel(undefined);
  }

  function dismiss() {
    setPanel(undefined);
    setError(undefined);
  }

  function setOpen(folder: string, open: boolean) {
    const next = new Set(closed);
    if (open) next.delete(folder);
    else next.add(folder);
    setClosed(next);
  }

  function show(next: Panel) {
    setError(undefined);
    // So that what gets created is visible.
    if (next.mode.startsWith("new-")) setOpen(next.path, true);
    setPanel(next);
  }

  function newForms(folder: string) {
    if (panel?.path !== folder) return null;
    if (panel.mode === "new-drawing") {
      return (
        <NameForm
          submitLabel="Create"
          placeholder="Drawing name"
          onSubmit={(name) => submit(() => actions.createDrawing(folder, name))}
          onCancel={dismiss}
        />
      );
    }
    if (panel.mode === "new-folder") {
      return (
        <NameForm
          submitLabel="Create"
          placeholder="Folder name"
          onSubmit={(name) => submit(() => actions.createFolder(folder, name))}
          onCancel={dismiss}
        />
      );
    }
    return null;
  }

  function panelFor(node: TreeNode) {
    if (panel?.path !== node.path) return null;
    if (panel.mode === "menu") {
      return (
        <div className="entry-menu" role="menu" onKeyDown={(e) => e.key === "Escape" && dismiss()}>
          {MENU.filter((item) => node.type === "folder" || !item.foldersOnly).map((item) => (
            <button key={item.mode} role="menuitem" onClick={() => show({ path: node.path, mode: item.mode })}>
              {item.label}
            </button>
          ))}
          {node.type === "drawing" && (
            <>
            <button role="menuitem" onClick={() => submit(() => actions.duplicate(node.path))}>
              Duplicate
            </button>
            <button
              role="menuitem"
              onClick={() => {
                dismiss();
                onExport(node.path);
              }}
            >
              Export to folder
            </button>
            </>
          )}
          <button className="danger" role="menuitem" onClick={() => submit(() => actions.moveToTrash(node.path))}>
            Move to trash
          </button>
        </div>
      );
    }
    if (panel.mode === "rename") {
      return (
        <NameForm
          submitLabel="Rename"
          initial={node.name}
          onSubmit={(name) => submit(() => actions.rename(node, name))}
          onCancel={dismiss}
        />
      );
    }
    if (panel.mode === "move") {
      const folders = ["", ...flatten(tree).filter((n) => n.type === "folder").map((n) => n.path)];
      return (
        <MoveForm
          destinations={folders.filter((f) => f !== parentOf(node.path) && !isWithin(f, node.path))}
          onSubmit={(folder) => submit(() => actions.moveInto(node.path, folder))}
          onCancel={dismiss}
        />
      );
    }
    return newForms(node.path);
  }

  function list(nodes: TreeNode[]) {
    return (
      <ul>
        {nodes.map((node) => {
          const expanded = node.type === "folder" && !closed.has(node.path);
          const menuShown = panel?.path === node.path && panel.mode === "menu";
          return (
            <li key={node.path} data-path={node.path}>
              <div
                className="entry"
                draggable={!viewOnly}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", node.path);
                  setDragged(node.path);
                }}
                onDragEnd={endDrag}
                onDragOver={(e) => dragOver(e, node.type === "folder" ? node.path : undefined)}
                onDrop={(e) => (node.type === "folder" ? drop(e, node.path) : e.stopPropagation())}
                data-drop-target={target === node.path || undefined}
              >
                {node.type === "folder" ? (
                  <button
                    className="entry-name"
                    aria-expanded={expanded}
                    onClick={() => setOpen(node.path, !expanded)}
                  >
                    <span className="entry-chevron" data-expanded={expanded}>
                      <ChevronGlyph />
                    </span>
                    <FolderGlyph />
                    <span className="entry-label">{node.name}</span>
                  </button>
                ) : (
                  <button
                    className="entry-name"
                    aria-current={node.path === openPath ? "page" : undefined}
                    onClick={() => perform(() => actions.open(node.path))}
                  >
                    <span className="entry-chevron" aria-hidden="true" />
                    <DrawingGlyph />
                    <span className="entry-label">{node.name}</span>
                  </button>
                )}
                {!viewOnly && (
                  <button
                    className="entry-actions"
                    aria-label={`Actions for ${node.name}`}
                    aria-haspopup="menu"
                    aria-expanded={menuShown}
                    onClick={() => (menuShown ? dismiss() : show({ path: node.path, mode: "menu" }))}
                  >
                    <DotsGlyph />
                  </button>
                )}
              </div>
              {!viewOnly && panelFor(node)}
              {node.type === "folder" && expanded && list(node.children)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <nav className="file-browser" aria-label="Drawings" data-shown={shown} inert={!shown}>
      <header className="file-header">
        <h2>Drawings</h2>
        <div className="file-header-actions">
          <button
            className="sidebar-icon-button"
            aria-label="Search drawings"
            aria-haspopup="dialog"
            title={`Search drawings (${navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl+"}P)`}
            onClick={onSearch}
          >
            <SearchGlyph />
          </button>
          <button className="sidebar-icon-button" aria-label="Hide sidebar" title="Hide sidebar" onClick={onHide}>
            <SidebarGlyph />
          </button>
        </div>
      </header>
      {!viewOnly && <FolderButton folder={folder} actions={actions} />}
      {!viewOnly && (
        <div className="file-toolbar">
          <button className="primary" onClick={() => show({ path: "", mode: "new-drawing" })}>
            <PlusGlyph />
            New drawing
          </button>
          <button
            className="icon-only"
            aria-label="New folder"
            title="New folder"
            onClick={() => show({ path: "", mode: "new-folder" })}
          >
            <FolderPlusGlyph />
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!viewOnly && newForms("")}
      <div
        className="file-tree"
        onDragOver={(e) => dragOver(e, "")}
        onDragLeave={(e) => {
          // Left the sidebar's tree altogether, rather than moved within it.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTarget(undefined);
        }}
        onDrop={(e) => drop(e, "")}
        data-drop-target={target === "" || undefined}
      >
        {list(tree)}
      </div>
      {!viewOnly && <TrashButton actions={actions} />}
    </nav>
  );
}
