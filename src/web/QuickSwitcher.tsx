// The quick switcher: Cmd+P (or Ctrl+P), or the sidebar's search button, opens
// a box that finds drawings by name and by the words inside them.
import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import type { SearchResult } from "../shared/protocol";
import { ApiError, searchDrawings } from "./api";
import { DrawingGlyph } from "./glyphs";

/** How long typing has to pause before the server is asked. */
const DEBOUNCE_MS = 60;

/**
 * Cmd+P or Ctrl+P, and nothing else held: the browser would print, and the
 * editor has its own idea of what P means.
 */
export const isSwitcherShortcut = (event: globalThis.KeyboardEvent) =>
  (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "p";

/** Calls `onShortcut` on Cmd+P, ahead of the editor and instead of printing. */
export function useSwitcherShortcut(onShortcut: () => void) {
  const latest = useRef(onShortcut);
  latest.current = onShortcut;
  useEffect(() => {
    const listen = (event: globalThis.KeyboardEvent) => {
      if (!isSwitcherShortcut(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current();
    };
    // On the window, capturing, so that it runs before anything in the page.
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, []);
}

/** Keeps what happens in the switcher away from the editor around it. */
const keepInside = (event: SyntheticEvent) => event.stopPropagation();

export function QuickSwitcher({ onOpen, onClose }: { onOpen: (path: string) => Promise<void>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>();
  /** The query `results` are for. */
  const [answered, setAnswered] = useState<string>();
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    dialog.current!.showModal();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const found = await searchDrawings(query, controller.signal);
        setResults(found);
        setAnswered(query);
        setSelected(0);
        setError(undefined);
      } catch (failure) {
        if (controller.signal.aborted) return;
        setError(failure instanceof ApiError ? failure.message : "Couldn't search your drawings.");
      }
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    list.current?.querySelector(`[aria-selected="true"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected, results]);

  async function open(result: SearchResult | undefined) {
    if (!result || opening) return;
    setOpening(true);
    setError(undefined);
    try {
      // Saves the drawing that is open first.
      await onOpen(result.path);
      dialog.current?.close();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setOpening(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = results?.length ?? 0;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (count === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelected((current) => (current + step + count) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Only once the results are for what was typed, so Enter can't open something stale.
      if (answered === query) void open(results?.[selected]);
    }
  }

  const optionId = (index: number) => `switcher-option-${index}`;
  const active = results && results.length > 0 ? optionId(selected) : undefined;

  return (
    <dialog
      ref={dialog}
      className="app-dialog switcher"
      aria-label="Quick switcher"
      onClose={onClose}
      onKeyDown={keepInside}
      onKeyUp={keepInside}
      onCopy={keepInside}
      onCut={keepInside}
      onPaste={keepInside}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog itself.
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <input
        className="switcher-input"
        type="text"
        role="combobox"
        aria-label="Find a drawing"
        aria-expanded={results !== undefined && results.length > 0}
        aria-controls="switcher-results"
        aria-activedescendant={active}
        aria-autocomplete="list"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        autoFocus
        placeholder="Find a drawing by name or by what's in it"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {error && <p role="alert">{error}</p>}
      <ul ref={list} id="switcher-results" className="switcher-results" role="listbox" aria-label="Drawings found">
        {results?.map((result, index) => (
          <li
            key={result.path}
            id={optionId(index)}
            role="option"
            aria-selected={index === selected}
            onMouseMove={() => setSelected(index)}
            onClick={() => open(result)}
          >
            <DrawingGlyph />
            <span className="switcher-text">
              <span className="switcher-line">
                <strong>{result.name}</strong>
                {result.folder && <span className="switcher-folder">{result.folder}</span>}
              </span>
              {result.excerpt && <span className="switcher-excerpt">{result.excerpt}</span>}
            </span>
          </li>
        ))}
      </ul>
      {results?.length === 0 && answered === query && (
        <p className="switcher-empty" role="status">
          {query.trim() ? `No drawings match "${query.trim()}".` : "There are no drawings yet."}
        </p>
      )}
      <footer className="switcher-hints" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> choose</span>
        <span><kbd>↵</kbd> open</span>
        <span><kbd>esc</kbd> close</span>
      </footer>
    </dialog>
  );
}
