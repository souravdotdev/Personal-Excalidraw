// "Export to folder": SVG and PNG files of a drawing, written beside it when the user asks.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ExportedFile, ExportFormat } from "../shared/protocol";
import { readExports } from "./api";
import { DEFAULT_EXPORT, type ExportOptions } from "./exportFiles";
import { drawingName, fileName } from "./paths";
import type { Actions } from "./workspace";

const SCALES = [1, 2, 3, 4];

/** A size in bytes, as people read it: "812 B", "14.2 KB". */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface Props {
  /** The drawing to export. */
  path: string;
  actions: Actions;
  onClose: () => void;
}

export function ExportDialog({ path, actions, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<ExportOptions>(DEFAULT_EXPORT);
  const [busy, setBusy] = useState(false);
  const [written, setWritten] = useState<ExportedFile[]>();
  const [error, setError] = useState<string>();
  /** Earlier exports this one would replace, while the user is asked about them. */
  const [replacing, setReplacing] = useState<string[]>();

  useEffect(() => dialog.current!.showModal(), []);

  function toggle(format: ExportFormat, on: boolean) {
    setOptions((last) => ({
      ...last,
      // Kept in a fixed order, SVG first.
      formats: (["svg", "png"] as const).filter((f) => (f === format ? on : last.formats.includes(f))),
    }));
  }

  /** Exports, first asking about any file it would replace unless `replace` says that's been agreed. */
  async function run(replace: boolean) {
    setBusy(true);
    setError(undefined);
    setWritten(undefined);
    setReplacing(undefined);
    try {
      if (!replace) {
        const names = new Set(options.formats.map((format) => `${fileName(path)}.${format}`));
        const existing = (await readExports(path)).filter((name) => names.has(name));
        if (existing.length > 0) return setReplacing(existing);
      }
      setWritten(await actions.exportDrawing(path, options, replace));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(false);
  }

  return (
    <dialog ref={dialog} className="trash export-dialog" aria-labelledby="export-title" onClose={onClose}>
      <header>
        <h2 id="export-title">Export to folder</h2>
        <button onClick={() => dialog.current!.close()}>Close</button>
      </header>
      <p className="export-where">
        Written beside <strong>{drawingName(path)}</strong>.
      </p>
      <form onSubmit={submit}>
        <fieldset disabled={busy || replacing !== undefined}>
          <label>
            <input type="checkbox" checked={options.formats.includes("svg")} onChange={(e) => toggle("svg", e.target.checked)} />
            SVG
          </label>
          <label>
            <input type="checkbox" checked={options.formats.includes("png")} onChange={(e) => toggle("png", e.target.checked)} />
            PNG
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.embed}
              onChange={(e) => setOptions((last) => ({ ...last, embed: e.target.checked }))}
            />
            Embed the drawing
          </label>
          <label className="export-scale">
            PNG scale
            <select
              aria-label="PNG scale"
              value={options.scale}
              disabled={!options.formats.includes("png")}
              onChange={(e) => setOptions((last) => ({ ...last, scale: Number(e.target.value) }))}
            >
              {SCALES.map((scale) => (
                <option key={scale} value={scale}>
                  {scale}×
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {written && (
          <div role="status" className="export-written">
            <p>Exported:</p>
            <ul>
              {written.map((file) => (
                <li key={file.name}>
                  <span>{file.name}</span>
                  <span>{formatSize(file.size)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {replacing ? (
          <div className="export-replace">
            <p>
              {replacing.join(" and ")} already {replacing.length === 1 ? "exists" : "exist"}. Replace{" "}
              {replacing.length === 1 ? "it" : "them"}?
            </p>
            <footer>
              <button type="button" autoFocus onClick={() => setReplacing(undefined)}>
                Cancel
              </button>
              <button type="button" className="danger" onClick={() => run(true)}>
                Replace
              </button>
            </footer>
          </div>
        ) : (
          <footer>
            <button type="submit" className="primary" disabled={busy || options.formats.length === 0}>
              {busy ? "Exporting…" : "Export"}
            </button>
          </footer>
        )}
      </form>
    </dialog>
  );
}
