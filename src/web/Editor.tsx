import { Excalidraw, serializeAsJSON, useHandleLibrary } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { AppState, ExcalidrawImperativeAPI, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useImperativeHandle, useState, type Ref } from "react";
import type { Snippet } from "../shared/snippet";
import { ApiError, createDrawing, ensureFolder, saveDrawing } from "./api";
import { createAutosave } from "./autosave";
import { HistoryButton, type Restore } from "./HistoryView";
import { IconSidebar, IconSidebarTrigger } from "./IconSidebar";
import { libraryOptions } from "./library";
import { LocalMainMenu, localOnlyProps } from "./localOnly";
import { drawingName, parentOf } from "./paths";
import { RemovedNotice } from "./RemovedNotice";
import { showVersion } from "./restoreVersion";
import { SaveIndicator, type SaveState } from "./SaveIndicator";
import { SnippetDialog } from "./SnippetDialog";
import { SnippetEditTriggers } from "./SnippetEditing";
import { SnippetsSidebar, SnippetsSidebarTrigger, type SnippetDialogRequest } from "./SnippetsPanel";
import { insertSnippet, keepColours, replaceSnippet } from "./snippets";
import { UnsavedActions } from "./UnsavedActions";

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
  /** Content hash of the file as last loaded or saved. */
  hash(): string;
  /** True until every change is on disk. */
  hasUnsaved(): boolean;
  /** True if the last save found that the file had changed on disk. */
  conflicted(): boolean;
  /** The drawing as it is now, in the format of its file. */
  content(): string;
  /** Resolves once every change is on disk; rejects if it can't be saved. */
  flush(): Promise<void>;
  /**
   * Renames or moves the open file. `move` does it and returns the new path;
   * saving waits meanwhile and continues there.
   */
  relocate(move: () => Promise<string>): Promise<void>;
  /** Says whether the file is missing. While it is, nothing is saved. */
  setRemoved(removed: boolean): void;
  /** Writes the drawing back to where its removed file was. */
  saveAgain(): Promise<void>;
  /** The editor itself, once it has started. */
  api(): ExcalidrawImperativeAPI | null;
  /** What the user is in the middle of, such as "drawing" or "typing"; nothing if they're idle. */
  busy(): string | undefined;
  /** Shows the drawing `content` in place of what is there, as one undo step. */
  showVersion(content: string): Promise<void>;
}

/** Tracks one open drawing and writes it back to its file. */
function createSession(
  drawing: OpenDrawing,
  onSaveState: (state: SaveState) => void,
  onRemoved: (removed: boolean) => void,
  onConflict: (editor: EditorHandle) => void,
  mayEdit: () => boolean,
) {
  let path = drawing.path;
  let hash = drawing.hash;
  let scene: Scene;
  let seen: string | undefined;
  let removed = false;
  let conflicted = false;
  let api: ExcalidrawImperativeAPI | null = null;

  const content = () => serializeAsJSON(...toFile(scene));

  const autosave = createAutosave(async () => {
    try {
      ({ hash } = await saveDrawing(path, content(), hash));
      conflicted = false;
    } catch (error) {
      if (error instanceof ApiError && error.code === "not-found") setRemoved(true);
      if (error instanceof ApiError && error.code === "stale") {
        conflicted = true;
        onConflict(session);
      }
      throw error;
    }
  }, (status, error) => onSaveState({ status, error }));

  function setRemoved(next: boolean) {
    if (next === removed) return;
    removed = next;
    onRemoved(next);
    if (next) autosave.suspend();
    else autosave.resume();
  }

  const session = {
    content,
    conflicted: () => conflicted,
    setRemoved,
    async saveAgain() {
      await ensureFolder(parentOf(path));
      // Fails rather than overwrite, if a file has turned up there meanwhile.
      ({ hash } = await createDrawing(path, content()));
      setRemoved(false);
    },
    api: () => api,
    async showVersion(content: string) {
      if (!api) throw new Error("The editor hasn't started yet.");
      await showVersion(api, content);
    },
    setApi(next: ExcalidrawImperativeAPI | null) {
      api = next;
    },
    busy() {
      const state = api?.getAppState();
      if (!state) return undefined;
      if (state.editingTextElement) return "typing";
      // A stroke, a drag, a resize, or a line with more points to come.
      if (state.newElement || state.multiElement || state.cursorButton === "down") return "drawing";
      return undefined;
    },
    hash: () => hash,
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
      // A view-only editor still allows a few changes, such as showing the grid.
      if (changed && mayEdit()) autosave.changed();
    },
  };
  return session;
}

/**
 * No "Open" in the menu and no Cmd+O: it would load a file over this drawing.
 * Files come in by being dragged in, as new drawings. Giving the editor a theme
 * would take away its own switch between light and dark, so that is asked for.
 */
const UI_OPTIONS = { canvasActions: { loadScene: false, toggleTheme: true } };

const toFile = ([elements, appState, files]: Scene) => [elements, appState, files, "local"] as const;

/** Hands the browser a file to put in Downloads. */
function download(fileName: string, content: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
}

interface Props {
  drawing: OpenDrawing;
  /** The user asked for the removed file to be written again. */
  onSaveAgain: () => Promise<void>;
  /** A save found that the file had changed on disk. Called again on each retry. */
  onConflict: (editor: EditorHandle) => void;
  /** The user gave up on saving the changes. */
  onDiscard: () => void;
  /** Another tab is the one editing. */
  viewOnly: boolean;
  /** False once changes made here should no longer be saved. */
  mayEdit: () => boolean;
  /** The user chose "Export to folder" from the editor's menu. */
  onExportToFolder: () => void;
  /** What the History dialog can do with a Version, if this tab may change things. */
  restore?: Restore;
  ref?: Ref<EditorHandle>;
}

/** Edits one drawing. Give it a new `key` to open another. */
export function Editor({ drawing, onSaveAgain, onConflict, onDiscard, viewOnly, mayEdit, onExportToFolder, restore, ref }: Props) {
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });
  const [removed, setRemoved] = useState(false);
  const [session] = useState(() => createSession(drawing, setSaveState, setRemoved, onConflict, mayEdit));
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  /** Every drawing opens dark. Follows the editor's own switch from there. */
  const [theme, setTheme] = useState<AppState["theme"]>("dark");
  /** The snippet dialog, when shown, and what it does with the picture. */
  const [snippetDialog, setSnippetDialog] = useState<SnippetDialogRequest>();
  const editSnippet = useCallback(
    (id: string, snippet: Snippet) =>
      setSnippetDialog({ kind: snippet.kind, initial: snippet, onApply: (picture) => replaceSnippet(api!, id, picture) }),
    [api],
  );
  const newSnippet = (kind: Snippet["kind"]) =>
    setSnippetDialog({ kind, onApply: (picture) => insertSnippet(api!, picture) });
  const name = drawingName(drawing.path);
  const [initialData] = useState<ImportedDataState>(() => ({
    ...drawing.data,
    files: keepColours(drawing.data.elements ?? [], drawing.data.files ?? {}),
  }));

  useImperativeHandle(ref, () => session, [session]);
  useEffect(() => session.stop, [session]);
  useHandleLibrary({ excalidrawAPI: api, ...libraryOptions });

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (session.hasUnsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [session]);

  const unsaved = { onDownload: () => download(`${name}.excalidraw`, session.content()), onDiscard };

  return (
    <>
      <Excalidraw
        {...localOnlyProps}
        autoFocus
        UIOptions={UI_OPTIONS}
        initialData={initialData}
        name={name}
        theme={theme}
        onChange={(elements, appState, files) => {
          setTheme(appState.theme);
          session.onChange(elements, appState, files);
        }}
        excalidrawAPI={(next) => {
          session.setApi(next);
          setApi(next);
        }}
        // Left undefined otherwise, so the editor's own view mode still works.
        viewModeEnabled={viewOnly ? true : undefined}
        renderTopRightUI={() => (
          <>
            {/* Only looks, so a view-only tab has it too. */}
            <HistoryButton path={drawing.path} theme={theme} restore={viewOnly ? undefined : restore} />
            {!viewOnly && <SnippetsSidebarTrigger />}
            {!viewOnly && <IconSidebarTrigger />}
          </>
        )}
      >
        {/* Exporting saves the drawing first, which a view-only tab doesn't do. */}
        <LocalMainMenu
          onExportToFolder={viewOnly ? undefined : onExportToFolder}
          onNewSnippet={viewOnly ? undefined : () => newSnippet("code")}
          onNewNote={viewOnly ? undefined : () => newSnippet("note")}
        />
        {!viewOnly && <IconSidebar api={api} />}
        {!viewOnly && <SnippetsSidebar api={api} openDialog={setSnippetDialog} />}
      </Excalidraw>
      {!viewOnly && api && <SnippetEditTriggers api={api} onEdit={editSnippet} />}
      {snippetDialog && api && (
        <SnippetDialog
          {...snippetDialog}
          onClose={() => {
            setSnippetDialog(undefined);
            // Opening the dialog closed the panel it came from, which the user returns to.
            if (snippetDialog.returnTo) api.toggleSidebar({ name: snippetDialog.returnTo, force: true });
            // The editor only hears shortcuts, such as undo, while it has the focus.
            else document.querySelector<HTMLElement>(".excalidraw-container")?.focus();
          }}
        />
      )}
      {removed ? (
        // A view-only tab with nothing to lose has no reason to write the file.
        (!viewOnly || session.hasUnsaved()) && (
          <RemovedNotice name={name} onSaveAgain={onSaveAgain} {...unsaved} />
        )
      ) : (
        saveState.status === "failed" && (
          <div className="notice" role="alert">
            <span>"{name}" has changes that can't be saved.</span>
            <UnsavedActions {...unsaved} />
          </div>
        )
      )}
      <SaveIndicator state={saveState} removed={removed} />
    </>
  );
}
