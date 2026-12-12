// Writing or changing a Snippet, code or a Note, in an editor that looks like
// its card.
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { LANGUAGES, SNIPPET_THEMES, type CodeSource, type Language, type Snippet, type SnippetTheme } from "../shared/snippet";
import { CodeEditor } from "./CodeEditor";
import { NoteEditor } from "./NoteEditor";
import { drawCode, drawNote, type SnippetPicture } from "./snippets";

/** What the dialog edits. A note has no language, and ignores it. */
type Draft = CodeSource;

const NEW: Record<Snippet["kind"], Draft> = {
  code: { source: "", language: "typescript", theme: "dark" },
  // A note reads like paper by default.
  note: { source: "", language: "markdown", theme: "light" },
};

const draw = (kind: Snippet["kind"], { source, language, theme }: Draft) =>
  kind === "note" ? drawNote({ source, theme }) : drawCode({ source, language, theme });

/** Keeps the editor's shortcuts and paste handling away from what is typed here. */
const keepInside = (event: SyntheticEvent) => event.stopPropagation();

/** What a snippet being changed is drawn from. */
export interface SnippetDraft {
  source: string;
  language?: Language;
  theme: SnippetTheme;
}

interface Props {
  kind: Snippet["kind"];
  /** The snippet being changed; a new one if not given. */
  initial?: SnippetDraft;
  /**
   * Given for a snippet kept in the Snippets panel: the dialog asks for its
   * name, starting with this, and saves rather than inserts.
   */
  name?: string;
  /**
   * Puts the picture in the drawing, or keeps it in the Snippets panel under
   * `name`. The dialog closes once it resolves.
   */
  onApply: (picture: SnippetPicture, name: string) => void | Promise<void>;
  onClose: () => void;
}

export function SnippetDialog({ kind, initial, name: initialName, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState<Draft>(() => ({ ...NEW[kind], ...initial }));
  const naming = initialName !== undefined;
  const [name, setName] = useState(initialName ?? "");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const editing = initial !== undefined;

  useEffect(() => {
    dialog.current!.showModal();
  }, []);

  const update = (change: Partial<Draft>) => {
    setCode((current) => ({ ...current, ...change }));
    // What was wrong may not be any more.
    setError(undefined);
  };

  async function apply() {
    setBusy(true);
    setError(undefined);
    try {
      const picture = await draw(kind, code);
      // Cancelled while the picture was being drawn.
      if (!dialog.current?.open) return;
      await onApply(picture, name.trim());
      dialog.current?.close();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="app-dialog snippet-dialog"
      data-kind={kind}
      aria-labelledby="snippet-title"
      onClose={onClose}
      onKeyDown={keepInside}
      onKeyUp={keepInside}
      onPaste={keepInside}
      onCopy={keepInside}
      onCut={keepInside}
      onWheel={keepInside}
    >
      <header>
        <h2 id="snippet-title">{`${editing ? "Edit" : "New"} ${kind === "note" ? "note" : "code snippet"}`}</h2>
        <button onClick={() => dialog.current!.close()}>Cancel</button>
      </header>
      {naming && (
        <label className="snippet-name">
          <span>Name</span>
          <input
            type="text"
            autoFocus={!editing}
            spellCheck={false}
            placeholder={kind === "note" ? "What the note is about" : "What the code does"}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <div className="snippet-fields">
        {kind === "code" && (
          <label className="snippet-language">
            <span>Language</span>
            <select value={code.language} onChange={(e) => update({ language: e.target.value as Language })}>
              {LANGUAGES.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="snippet-theme" role="radiogroup" aria-label="Theme">
          {SNIPPET_THEMES.map((theme) => (
            <label key={theme}>
              <input
                type="radio"
                name="snippet-theme"
                value={theme}
                checked={code.theme === theme}
                onChange={() => update({ theme })}
              />
              <span>{theme === "dark" ? "Dark" : "Light"}</span>
            </label>
          ))}
        </div>
      </div>
      {kind === "note" ? (
        <NoteEditor
          source={code.source}
          theme={code.theme}
          autoFocus={!naming || editing}
          onChange={(source) => update({ source })}
        />
      ) : (
        <CodeEditor
          source={code.source}
          language={code.language}
          theme={code.theme}
          autoFocus={!naming || editing}
          onChange={(source) => update({ source })}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className="primary" disabled={busy || !code.source.trim() || (naming && !name.trim())} onClick={apply}>
          {naming ? "Save" : editing ? "Apply" : "Insert"}
        </button>
      </footer>
    </dialog>
  );
}
