// The version history of the drawings: the History dialog for the open
// drawing, and a notice when versions aren't being kept.
import { exportToSvg, loadFromBlob } from "@excalidraw/excalidraw";
import type { AppState } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { HistoryStatus, Version } from "../shared/protocol";
import { formatSize } from "../shared/text";
import { readHistoryStatus, readVersion, readVersions, tidyHistory } from "./api";
import { HistoryGlyph } from "./glyphs";
import { drawingName } from "./paths";
import { keepColours } from "./snippets";

type Theme = AppState["theme"];

/** How often the server is asked whether the history works. */
const STATUS_POLL_MS = 5000;

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

/** A picture of a drawing's content as the canvas shows it, drawn by the editor's own export. */
async function picture(content: string, theme: Theme): Promise<SVGSVGElement> {
  const { elements, appState, files } = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
  const svg = await exportToSvg({
    elements: elements.filter((element) => !element.isDeleted),
    appState: { ...appState, exportBackground: true, exportWithDarkMode: theme === "dark" },
    files: files && keepColours(elements, files),
  });
  // Fits the preview, whatever the drawing's size.
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return svg;
}

/** What can be done with a Version of the open drawing. Each rejects with the reason it failed. */
export interface Restore {
  /** Puts the version back into the open drawing, once its current state is kept. */
  into(path: string, version: Version): Promise<void>;
  /** Makes a new drawing of the version beside the original, which stays as it is. */
  asCopy(path: string, version: Version): Promise<void>;
}

/** Shows one version's picture, without touching the open drawing. */
function Preview({ path, version, theme }: { path: string; version: Version; theme: Theme }) {
  const holder = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;
    setError(undefined);
    readVersion(path, version.id)
      .then((content) => picture(content, theme))
      .then(
        (svg) => current && holder.current?.replaceChildren(svg),
        (failure: Error) => {
          if (!current) return;
          holder.current?.replaceChildren();
          setError(`Couldn't show this version. ${failure.message}`);
        },
      );
    return () => {
      current = false;
    };
  }, [path, version.id, theme]);

  return (
    <div className="history-preview">
      <div
        ref={holder}
        className="history-picture"
        data-theme={theme}
        role="img"
        aria-label={`Preview of the version from ${when.format(new Date(version.date))}`}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function HistoryDialog({ path, theme, restore, onClose }: { path: string; theme: Theme; restore?: Restore; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<Version[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialog.current!.showModal();
    readVersions(path).then(
      (found) => {
        setVersions(found);
        setSelected(found[0]?.id);
      },
      (failure: Error) => setError(failure.message),
    );
  }, [path]);

  const shown = versions?.find((version) => version.id === selected);

  const keepFromEditor = (event: { stopPropagation(): void }) => event.stopPropagation();

  /** Does something with the shown version, and closes the dialog once it worked. */
  async function act(action: (path: string, version: Version) => Promise<void>) {
    if (!shown) return;
    setBusy(true);
    setError(undefined);
    try {
      await action(path, shown);
      dialog.current?.close();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  // Outside the editor's own markup, so that its styles don't apply. Keys and
  // pointers are kept from it too: Delete here must not delete a shape.
  return createPortal(
    <dialog
      ref={dialog}
      className="app-dialog history-dialog"
      aria-labelledby="history-title"
      onClose={onClose}
      onKeyDown={keepFromEditor}
      onPointerDown={keepFromEditor}
      onWheel={keepFromEditor}
    >
      <header>
        <div className="history-heading">
          <h2 id="history-title">History</h2>
          <span>{drawingName(path)}</span>
        </div>
        <button onClick={() => dialog.current!.close()}>Close</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {versions?.length === 0 && (
        <p className="history-empty">
          No earlier versions yet. One is kept a couple of minutes after you stop editing.
        </p>
      )}
      {versions !== undefined && versions.length > 0 && (
        <div className="history-body">
          <ul className="history-list" aria-label="Versions">
            {versions.map((version) => (
              <li key={version.id}>
                <button aria-current={version.id === selected ? "true" : undefined} onClick={() => setSelected(version.id)}>
                  <time dateTime={version.date}>{when.format(new Date(version.date))}</time>
                  {version.path !== path && <span>as {drawingName(version.path)}</span>}
                </button>
              </li>
            ))}
          </ul>
          {shown && (
            <div className="history-shown">
              <Preview path={path} version={shown} theme={theme} />
              {restore && (
                <footer className="history-actions">
                  <button disabled={busy} onClick={() => act(restore.asCopy)}>
                    Restore as copy
                  </button>
                  <button className="primary" disabled={busy} onClick={() => act(restore.into)}>
                    Restore
                  </button>
                </footer>
              )}
            </div>
          )}
        </div>
      )}
    </dialog>,
    document.body,
  );
}

/** Opens the open drawing's history, previewed in the canvas's `theme`. */
export function HistoryButton({ path, theme, restore }: { path: string; theme: Theme; restore?: Restore }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button className="history-button" title="History" aria-haspopup="dialog" onClick={() => setShown(true)}>
        <HistoryGlyph />
        History
      </button>
      {shown && (
        <HistoryDialog
          path={path}
          theme={theme}
          restore={restore}
          onClose={() => {
            setShown(false);
            // The editor only hears shortcuts, such as undo, while it has the focus.
            document.querySelector<HTMLElement>(".excalidraw-container")?.focus();
          }}
        />
      )}
    </>
  );
}


type TidyState = { kind: "offer" } | { kind: "tidying" } | { kind: "done"; message: string };

/**
 * Says so when the history has grown large, and offers to tidy it. Tidying
 * keeps every version; if the history is still large afterwards, it says so.
 */
function LargeHistoryNotice({
  bytes,
  viewOnly,
  onTidied,
}: {
  bytes: number;
  /** A view-only tab says how large the history is, but leaves tidying to the tab that edits. */
  viewOnly: boolean;
  onTidied: (status: HistoryStatus) => void;
}) {
  const [state, setState] = useState<TidyState>({ kind: "offer" });
  const [dismissed, setDismissed] = useState(false);

  async function tidy() {
    setState({ kind: "tidying" });
    try {
      const status = await tidyHistory();
      if (status.large) {
        setState({ kind: "done", message: `Tidied, but version history still takes up ${formatSize(status.large.bytes)}.` });
      }
      onTidied(status);
    } catch (error) {
      setState({ kind: "done", message: `Couldn't tidy version history. ${(error as Error).message}` });
    }
  }

  if (dismissed) return null;
  return (
    <div className="notice" role="alert">
      {state.kind === "done" ? (
        <span>{state.message}</span>
      ) : (
        <>
          <span>Version history is taking up {formatSize(bytes)}. Tidying packs it tightly and keeps every version.</span>
          {!viewOnly && (
            <button onClick={tidy} disabled={state.kind === "tidying"}>
              {state.kind === "tidying" ? "Tidying…" : "Tidy history"}
            </button>
          )}
        </>
      )}
      <button onClick={() => setDismissed(true)}>Dismiss</button>
    </div>
  );
}

/**
 * Says so when versions aren't being kept (saving goes on regardless), and
 * when the history has grown large.
 */
export function HistoryNotice({ viewOnly }: { viewOnly: boolean }) {
  const [problem, setProblem] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();
  const [large, setLarge] = useState<HistoryStatus["large"]>();

  useEffect(() => {
    let timer: number;
    let stopped = false;
    async function poll() {
      try {
        const status = await readHistoryStatus();
        setProblem(status.problem);
        setLarge(status.large);
      } catch {
        // The server may be restarting; the next poll asks again.
      }
      if (!stopped) timer = window.setTimeout(poll, STATUS_POLL_MS);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <>
      {problem && problem !== dismissed && (
        <div className="notice" role="alert">
          <span>{problem}</span>
          <button onClick={() => setDismissed(problem)}>Dismiss</button>
        </div>
      )}
      {large && <LargeHistoryNotice bytes={large.bytes} viewOnly={viewOnly} onTidied={(status) => setLarge(status.large)} />}
    </>
  );
}
