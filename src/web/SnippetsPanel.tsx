// The Snippets panel, beside Icons: the user's saved Snippets, to insert again.
import { Sidebar } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useState } from "react";
import type { SavedSnippet, Snippet } from "../shared/snippet";
import { createSavedSnippet, deleteSavedSnippet, readSavedSnippets, updateSavedSnippet } from "./api";
import { NameForm } from "./forms";
import { matches, onChange, pictureOf, rememberPicture } from "./savedSnippets";
import type { SnippetDraft } from "./SnippetDialog";
import { insertSnippet, type SnippetPicture } from "./snippets";

const NAME = "snippets";

export const SnippetsSidebarTrigger = () => (
  <Sidebar.Trigger name={NAME} title="Snippets">
    Snippets
  </Sidebar.Trigger>
);

/** What the snippet dialog is opened with. */
export interface SnippetDialogRequest {
  kind: Snippet["kind"];
  initial?: SnippetDraft;
  /** For a snippet kept in the panel: its name, which the dialog asks for. */
  name?: string;
  onApply: (picture: SnippetPicture, name: string) => void | Promise<void>;
  /** The panel to show again once the dialog closes. */
  returnTo?: string;
}

const describe = (saved: SavedSnippet) => (saved.kind === "note" ? "Note" : "Code");

function Preview({ saved }: { saved: SavedSnippet }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let current = true;
    pictureOf(saved).then(
      (picture) => current && setSrc(picture.file.dataURL),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [saved]);
  return src ? <img src={src} alt="" /> : <span className="snippets-drawing" aria-hidden="true" />;
}

/** What is open under an item: its menu, the rename form, or the question before deleting. */
type Panel = { id: string; mode: "menu" | "rename" | "delete" };

function SnippetBrowser({ api, openDialog }: { api: ExcalidrawImperativeAPI; openDialog: (request: SnippetDialogRequest) => void }) {
  const [saved, setSaved] = useState<SavedSnippet[]>();
  const [failed, setFailed] = useState<string>();
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel>();

  const reload = useCallback(
    () =>
      readSavedSnippets().then(
        (found) => {
          setSaved(found);
          setFailed(undefined);
        },
        (error: Error) => setFailed(`Couldn't read your snippets. ${error.message}`),
      ),
    [],
  );

  useEffect(() => {
    void reload();
    return onChange(() => void reload());
  }, [reload]);

  /** Runs a change to the collection, then shows the collection as it is now. */
  async function change(action: () => Promise<unknown>) {
    try {
      await action();
      setPanel(undefined);
    } catch (error) {
      setFailed((error as Error).message);
    }
    await reload();
  }

  const create = (kind: Snippet["kind"]) =>
    openDialog({
      kind,
      name: "",
      returnTo: NAME,
      onApply: async (picture, name) => {
        const { source, theme } = picture.snippet;
        const language = picture.snippet.kind === "code" ? picture.snippet.language : undefined;
        const fields = { kind, name, source, theme, ...(language ? { language } : {}) };
        await createSavedSnippet(fields);
        rememberPicture(fields, picture);
        await reload();
      },
    });

  const edit = (snippet: SavedSnippet) => {
    setPanel(undefined);
    openDialog({
      kind: snippet.kind,
      name: snippet.name,
      returnTo: NAME,
      initial: { source: snippet.source, language: snippet.language, theme: snippet.theme },
      onApply: async (picture, name) => {
        const { source, theme } = picture.snippet;
        const language = picture.snippet.kind === "code" ? picture.snippet.language : undefined;
        const changed = await updateSavedSnippet(snippet.id, { name, source, theme, ...(language ? { language } : {}) });
        rememberPicture(changed, picture);
        await reload();
      },
    });
  };

  async function insert(snippet: SavedSnippet) {
    try {
      insertSnippet(api, await pictureOf(snippet));
    } catch {
      api.setToast({ message: `Couldn't add ${snippet.name}.` });
    }
  }

  const shown = saved?.filter((snippet) => matches(snippet, query));

  return (
    <div className="snippets">
      {/* Not type="search": the editor would treat Delete and Backspace in it as
          meant for the drawing. */}
      <input
        type="text"
        role="searchbox"
        className="snippets-search"
        aria-label="Search snippets"
        placeholder="Search snippets"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="snippets-new">
        <button type="button" onClick={() => create("code")}>
          New code snippet
        </button>
        <button type="button" onClick={() => create("note")}>
          New note
        </button>
      </div>
      {failed && <p role="alert">{failed}</p>}
      <div className="snippets-results">
        {saved?.length === 0 && (
          <p className="snippets-empty">
            No snippets yet. Write one here, or select a snippet in the drawing and choose “Save to Snippets”.
          </p>
        )}
        {saved && saved.length > 0 && shown?.length === 0 && <p className="snippets-empty">No snippets match “{query}”</p>}
        <ul className="snippets-grid">
          {shown?.map((snippet) => (
            <li key={snippet.id} className="snippets-item">
              <button
                type="button"
                className="snippets-insert"
                title={`${snippet.name} (${describe(snippet)})`}
                aria-label={`Insert ${snippet.name}`}
                onClick={() => void insert(snippet)}
              >
                <span className="snippets-preview" data-theme={snippet.theme}>
                  <Preview saved={snippet} />
                </span>
              </button>
              <div className="snippets-caption">
                <span className="snippets-name">{snippet.name}</span>
                <button
                  type="button"
                  className="snippets-actions"
                  aria-label={`Actions for ${snippet.name}`}
                  aria-expanded={panel?.id === snippet.id}
                  onClick={() => setPanel(panel?.id === snippet.id ? undefined : { id: snippet.id, mode: "menu" })}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="5" cy="10" r="1.5" />
                    <circle cx="10" cy="10" r="1.5" />
                    <circle cx="15" cy="10" r="1.5" />
                  </svg>
                </button>
              </div>
              {panel?.id === snippet.id && panel.mode === "menu" && (
                <div className="entry-menu" role="menu" onKeyDown={(e) => e.key === "Escape" && setPanel(undefined)}>
                  <button role="menuitem" autoFocus onClick={() => edit(snippet)}>
                    Edit
                  </button>
                  <button role="menuitem" onClick={() => setPanel({ id: snippet.id, mode: "rename" })}>
                    Rename
                  </button>
                  <button className="danger" role="menuitem" onClick={() => setPanel({ id: snippet.id, mode: "delete" })}>
                    Delete
                  </button>
                </div>
              )}
              {panel?.id === snippet.id && panel.mode === "rename" && (
                <NameForm
                  submitLabel="Rename"
                  initial={snippet.name}
                  onSubmit={(name) => void change(() => updateSavedSnippet(snippet.id, { name }))}
                  onCancel={() => setPanel(undefined)}
                />
              )}
              {panel?.id === snippet.id && panel.mode === "delete" && (
                <div
                  className="inline-form snippets-confirm"
                  role="group"
                  aria-label={`Delete ${snippet.name}?`}
                  onKeyDown={(e) => e.key === "Escape" && setPanel(undefined)}
                >
                  <span>Delete “{snippet.name}”? Drawings that use it keep their copy.</span>
                  <button type="button" className="danger" onClick={() => void change(() => deleteSavedSnippet(snippet.id))}>
                    Yes, delete it
                  </button>
                  <button type="button" autoFocus onClick={() => setPanel(undefined)}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function SnippetsSidebar({
  api,
  openDialog,
}: {
  api: ExcalidrawImperativeAPI | null;
  openDialog: (request: SnippetDialogRequest) => void;
}) {
  const [docked, setDocked] = useState(false);
  return (
    <Sidebar name={NAME} docked={docked} onDock={setDocked} className="snippets-panel">
      <Sidebar.Header>Snippets</Sidebar.Header>
      {api && <SnippetBrowser api={api} openDialog={openDialog} />}
    </Sidebar>
  );
}
