// Writing or changing a Snippet: code, with a preview of its picture, or a Note,
// in an editor that looks like its card.
import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { LANGUAGES, SNIPPET_THEMES, type CodeSource, type Language, type Snippet, type SnippetTheme } from "../shared/snippet";
import { NoteEditor } from "./NoteEditor";
import { drawCode, drawNote, type SnippetPicture } from "./snippets";

/** How long typing has to pause before the preview is drawn again. */
const PREVIEW_DELAY = 250;

/** What the dialog edits. A note has no language, and ignores it. */
type Draft = CodeSource;

const NEW: Record<Snippet["kind"], Draft> = {
  code: { source: "", language: "typescript", theme: "dark" },
  // A note reads like paper by default.
  note: { source: "", language: "markdown", theme: "light" },
};

const draw = (kind: Snippet["kind"], { source, language, theme }: Draft, signal?: AbortSignal) =>
  kind === "note" ? drawNote({ source, theme }) : drawCode({ source, language, theme }, signal);

const sameCode = (a: CodeSource, b: CodeSource) =>
  a.source === b.source && a.language === b.language && a.theme === b.theme;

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
  /** The picture of `code` as it was when last drawn. */
  const [preview, setPreview] = useState<{ code: Draft; picture: SnippetPicture }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const editing = initial !== undefined;

  useEffect(() => {
    dialog.current!.showModal();
  }, []);

  useEffect(() => {
    // A note's editor is its own preview.
    if (kind === "note") return;
    if (!code.source.trim()) {
      setPreview(undefined);
      setError(undefined);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      draw(kind, code, controller.signal).then(
        (picture) => {
          if (controller.signal.aborted) return;
          setPreview({ code, picture });
          setError(undefined);
        },
        (failure: Error) => {
          if (!controller.signal.aborted) setError(failure.message);
        },
      );
    }, PREVIEW_DELAY);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [kind, code]);

  const update = (change: Partial<Draft>) => {
    setCode((current) => ({ ...current, ...change }));
    // What was wrong with a note may not be any more; code's preview says so itself.
    if (kind === "note") setError(undefined);
  };

  async function apply() {
    setBusy(true);
    setError(undefined);
    try {
      const picture = preview && sameCode(preview.code, code) ? preview.picture : await draw(kind, code);
      await onApply(picture, name.trim());
      dialog.current!.close();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Tab indents, as in a code editor. Escape still closes the dialog. */
  function indent(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Tab" || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    // Through the browser's own editing, so that its undo still works.
    document.execCommand("insertText", false, "\t");
  }

  // The last picture stays up while the next one is drawn, dimmed, so the preview doesn't flicker.
  const shown = code.source.trim() ? preview : undefined;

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
        <>
          <textarea
            className="snippet-source"
            aria-label="Code"
            autoFocus={!naming || editing}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            placeholder="Paste or type code"
            value={code.source}
            onChange={(e) => update({ source: e.target.value })}
            onKeyDown={indent}
          />
          <div className="snippet-preview" data-stale={shown !== undefined && !sameCode(shown.code, code)}>
            {shown ? (
              <img src={shown.picture.file.dataURL} alt="Preview" />
            ) : (
              <span>{code.source.trim() ? "Drawing preview…" : "The preview shows here."}</span>
            )}
          </div>
        </>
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
