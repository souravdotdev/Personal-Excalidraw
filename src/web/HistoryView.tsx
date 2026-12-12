// The version history of the drawings: the History dialog for the open
// drawing, and a notice when versions aren't being kept.
import { exportToSvg, loadFromBlob } from "@excalidraw/excalidraw";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Version } from "../shared/protocol";
import { readHistoryStatus, readVersion, readVersions } from "./api";
import { HistoryGlyph } from "./glyphs";
import { drawingName } from "./paths";

/** How often the server is asked whether the history works. */
const STATUS_POLL_MS = 5000;

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

/** A picture of a drawing's content, drawn by the editor's own export. */
async function picture(content: string): Promise<SVGSVGElement> {
  const { elements, appState, files } = await loadFromBlob(new Blob([content], { type: "application/json" }), null, null);
  const svg = await exportToSvg({
    elements: elements.filter((element) => !element.isDeleted),
    appState: { ...appState, exportBackground: true },
    files: files ?? null,
  });
  // Fits the preview, whatever the drawing's size.
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return svg;
}

/** Shows one version's picture, without touching the open drawing. */
function Preview({ path, version }: { path: string; version: Version }) {
  const holder = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;
    setError(undefined);
    readVersion(path, version.id)
      .then(picture)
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
  }, [path, version.id]);

  return (
    <div className="history-preview">
      <div
        ref={holder}
        className="history-picture"
        role="img"
        aria-label={`Preview of the version from ${when.format(new Date(version.date))}`}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function HistoryDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<Version[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState<string>();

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

  // Outside the editor's own markup, so that its styles don't apply. Keys and
  // pointers are kept from it too: Delete here must not delete a shape.
  return createPortal(
    <dialog
      ref={dialog}
      className="trash history-dialog"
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
          {shown && <Preview path={path} version={shown} />}
        </div>
      )}
    </dialog>,
    document.body,
  );
}

/** Opens the open drawing's history. */
export function HistoryButton({ path }: { path: string }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button className="history-button" title="History" aria-haspopup="dialog" onClick={() => setShown(true)}>
        <HistoryGlyph />
        History
      </button>
      {shown && <HistoryDialog path={path} onClose={() => setShown(false)} />}
    </>
  );
}

/** Says so when versions aren't being kept. Saving goes on regardless. */
export function HistoryNotice() {
  const [problem, setProblem] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();

  useEffect(() => {
    let timer: number;
    let stopped = false;
    async function poll() {
      try {
        setProblem((await readHistoryStatus()).problem);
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

  if (!problem || problem === dismissed) return null;
  return (
    <div className="notice" role="alert">
      <span>{problem}</span>
      <button onClick={() => setDismissed(problem)}>Dismiss</button>
    </div>
  );
}
