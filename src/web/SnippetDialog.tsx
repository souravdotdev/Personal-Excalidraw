// Writing or changing a code snippet, with a preview of its picture.
import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { LANGUAGES, type CodeSource, type Language, type SnippetTheme } from "../shared/snippet";
import { drawCode, type SnippetPicture } from "./snippets";

/** How long typing has to pause before the preview is drawn again. */
const PREVIEW_DELAY = 250;

const NEW_SNIPPET: CodeSource = { source: "", language: "typescript", theme: "dark" };

const sameCode = (a: CodeSource, b: CodeSource) =>
  a.source === b.source && a.language === b.language && a.theme === b.theme;

/** Keeps the editor's shortcuts and paste handling away from what is typed here. */
const keepInside = (event: SyntheticEvent) => event.stopPropagation();

interface Props {
  /** The snippet being changed; a new one if not given. */
  initial?: CodeSource;
  /** Puts the picture in the drawing. The dialog closes once it resolves. */
  onApply: (picture: SnippetPicture) => void | Promise<void>;
  onClose: () => void;
}

export function SnippetDialog({ initial, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState<CodeSource>(initial ?? NEW_SNIPPET);
  /** The picture of `code` as it was when last drawn. */
  const [preview, setPreview] = useState<{ code: CodeSource; picture: SnippetPicture }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const editing = initial !== undefined;

  useEffect(() => {
    dialog.current!.showModal();
  }, []);

  useEffect(() => {
    if (!code.source.trim()) {
      setPreview(undefined);
      setError(undefined);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      drawCode(code, controller.signal).then(
        (picture) => {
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
  }, [code]);

  const update = (change: Partial<CodeSource>) => setCode((current) => ({ ...current, ...change }));

  async function apply() {
    setBusy(true);
    setError(undefined);
    try {
      const picture = preview && sameCode(preview.code, code) ? preview.picture : await drawCode(code);
      await onApply(picture);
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
      className="trash snippet-dialog"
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
        <h2 id="snippet-title">{editing ? "Edit code snippet" : "New code snippet"}</h2>
        <button onClick={() => dialog.current!.close()}>Cancel</button>
      </header>
      <div className="snippet-fields">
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
        <div className="snippet-theme" role="radiogroup" aria-label="Theme">
          {(["dark", "light"] as SnippetTheme[]).map((theme) => (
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
      <textarea
        className="snippet-source"
        aria-label="Code"
        autoFocus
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
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className="primary" disabled={busy || !code.source.trim()} onClick={apply}>
          {editing ? "Apply" : "Insert"}
        </button>
      </footer>
    </dialog>
  );
}
