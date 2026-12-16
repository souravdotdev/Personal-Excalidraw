// Choosing the folder drawings are kept in. The server shows only folders
// inside the user's home folder, and only their names.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { DrawingsFolder, FolderListing } from "../shared/protocol";
import { browseFolders, createBrowsedFolder } from "./api";
import { ChevronGlyph, FolderGlyph, FolderPlusGlyph, UpDownGlyph, UpGlyph } from "./glyphs";
import type { Actions } from "./workspace";

/** The parts of the way from `root` down to `path`, each with where it leads. */
function crumbs(root: string, path: string) {
  const top = { name: root.split("/").filter(Boolean).pop() ?? "/", path: root };
  const rest = path.slice(root.length).split("/").filter(Boolean);
  return [top, ...rest.map((name, index) => ({ name, path: `${root}/${rest.slice(0, index + 1).join("/")}` }))];
}

function NewFolderForm({ onCreate, onCancel }: { onCreate: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    onCreate(name);
  }
  return (
    <form className="folder-new" onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}>
      <input aria-label="Folder name" autoFocus placeholder="Folder name" value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit">Create</button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function FolderDialog({ folder, actions, onClose }: { folder: DrawingsFolder; actions: Actions; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [listing, setListing] = useState<FolderListing>();
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  /** While a listing is on its way, the one shown is about to go, so nothing is made in it. */
  const [loading, setLoading] = useState(true);
  /** Counts the listings asked for, so that only the last one asked for is shown. */
  const asked = useRef(0);

  /** Shows the folders at `path`, or where the drawings are now if none is given. */
  async function go(path?: string) {
    const request = ++asked.current;
    setError(undefined);
    setCreating(false);
    setLoading(true);
    try {
      const next = await browseFolders(path);
      if (request === asked.current) setListing(next);
    } catch (failure) {
      if (request === asked.current) setError((failure as Error).message);
    } finally {
      if (request === asked.current) setLoading(false);
    }
  }

  useEffect(() => {
    dialog.current!.showModal();
    void go();
  }, []);

  async function create(name: string) {
    setError(undefined);
    try {
      await go(await createBrowsedFolder(listing!.path, name));
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  async function use() {
    setBusy(true);
    setError(undefined);
    try {
      await actions.chooseFolder(listing!.path);
      dialog.current!.close();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="app-dialog folder-dialog" aria-labelledby="folder-title" onClose={onClose}>
      <header>
        <h2 id="folder-title">Choose drawings folder</h2>
        <button onClick={() => dialog.current!.close()}>Cancel</button>
      </header>
      {listing && (
        <>
          <nav className="folder-crumbs" aria-label="Location">
            <ol>
              {crumbs(listing.root, listing.path).map((crumb, index, all) => (
                <li key={crumb.path}>
                  {index > 0 && <ChevronGlyph />}
                  {index === all.length - 1 ? (
                    <span aria-current="location">{crumb.name}</span>
                  ) : (
                    <button onClick={() => go(crumb.path)}>{crumb.name}</button>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <div className="folder-bar">
            <button disabled={listing.parent === null} onClick={() => go(listing.parent!)}>
              <UpGlyph />
              Up
            </button>
            <button disabled={loading} onClick={() => setCreating(true)}>
              <FolderPlusGlyph />
              New folder
            </button>
          </div>
          {creating && <NewFolderForm onCreate={create} onCancel={() => setCreating(false)} />}
          {listing.missing && (
            <p role="status">Your drawings folder, {listing.missing}, is no longer there. Choose another one.</p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="folder-scroll">
          <ul className="folder-list" aria-label="Folders">
            {listing.folders.map((child) => (
              <li key={child.path}>
                <button onClick={() => go(child.path)}>
                  <FolderGlyph />
                  <span>{child.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {listing.folders.length === 0 && <p className="folder-empty">No folders here.</p>}
          </div>
          <footer>
            <code title={listing.path}>{listing.path}</code>
            <button className="primary" disabled={busy || loading || listing.path === folder.path} onClick={use}>
              Use this folder
            </button>
          </footer>
        </>
      )}
      {!listing && error && <p role="alert">{error}</p>}
    </dialog>
  );
}

/** Shows which folder the drawings are in and opens the dialog to change it. */
export function FolderButton({ folder, actions }: { folder: DrawingsFolder | undefined; actions: Actions }) {
  const [shown, setShown] = useState(false);
  if (!folder) return null;
  return (
    <>
      <button
        className="folder-button"
        aria-label={`Drawings folder: ${folder.name}`}
        aria-haspopup="dialog"
        title={folder.path}
        onClick={() => setShown(true)}>
        <FolderGlyph />
        <span className="folder-name">{folder.name}</span>
        <span className="folder-change">Change</span>
        <UpDownGlyph />
      </button>
      {shown && <FolderDialog folder={folder} actions={actions} onClose={() => setShown(false)} />}
    </>
  );
}
