import { useEffect, useRef, useState } from "react";
import type { TrashEntry } from "../shared/protocol";
import { deleteFromTrash, emptyTrash, readTrash } from "./api";
import { drawingName, fileName, parentOf } from "./paths";
import type { Actions } from "./workspace";

const nameOf = ({ kind, originalPath }: TrashEntry) =>
  kind === "drawing" ? drawingName(originalPath) : fileName(originalPath);

function describe({ kind, originalPath, reason }: TrashEntry) {
  const what = kind === "drawing" ? "Drawing" : "Folder";
  const from = parentOf(originalPath) || "the drawings folder";
  return `${what} from ${from}${reason === "before-ai-edit" ? ", as it was before Claude's edit" : ""}`;
}

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A button that asks again before doing something that can't be undone. */
function ConfirmButton(props: { label: string; confirmLabel: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button onClick={() => setAsking(true)}>{props.label}</button>;
  return (
    <>
      <button
        className="danger"
        onClick={() => {
          setAsking(false);
          props.onConfirm();
        }}
      >
        {props.confirmLabel}
      </button>
      <button autoFocus onClick={() => setAsking(false)}>
        Cancel
      </button>
    </>
  );
}

function TrashDialog({ actions, onClose }: { actions: Actions; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<TrashEntry[]>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  /** Does something to the trash, then shows what is in it now, even if it failed. */
  async function perform(action: () => Promise<string | void>) {
    setMessage(undefined);
    setError(undefined);
    try {
      setMessage((await action()) ?? undefined);
    } catch (failure) {
      setError((failure as Error).message);
    }
    try {
      setEntries(await readTrash());
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  useEffect(() => {
    dialog.current!.showModal();
    perform(async () => {});
  }, []);

  return (
    <dialog ref={dialog} className="trash" aria-labelledby="trash-title" onClose={onClose}>
      <header>
        <h2 id="trash-title">Trash</h2>
        <button onClick={() => dialog.current!.close()}>Close</button>
      </header>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {entries?.length === 0 && <p>The trash is empty.</p>}
      {entries !== undefined && entries.length > 0 && (
        <>
          <ul>
            {entries.map((entry) => (
              <li key={entry.id}>
                <div className="trash-item">
                  <strong>{nameOf(entry)}</strong>
                  <span>{describe(entry)}</span>
                  <span>
                    Removed <time dateTime={entry.trashedAt}>{when.format(new Date(entry.trashedAt))}</time>
                  </span>
                </div>
                <button onClick={() => perform(async () => `Restored ${await actions.restore(entry.id)}`)}>
                  Restore
                </button>
                <ConfirmButton
                  label="Delete forever"
                  confirmLabel="Yes, delete forever"
                  onConfirm={() => perform(() => deleteFromTrash(entry.id))}
                />
              </li>
            ))}
          </ul>
          <footer>
            <ConfirmButton
              label="Empty trash"
              confirmLabel="Yes, delete everything"
              onConfirm={() => perform(emptyTrash)}
            />
          </footer>
        </>
      )}
    </dialog>
  );
}

/** Opens the trash. */
export function TrashButton({ actions }: { actions: Actions }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button className="trash-button" onClick={() => setShown(true)}>
        Trash
      </button>
      {shown && <TrashDialog actions={actions} onClose={() => setShown(false)} />}
    </>
  );
}
