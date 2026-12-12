import { drawingName } from "./paths";
import type { Conflict } from "./workspace";

interface Props {
  conflict: Conflict;
  onOpenCopy: () => void;
  onDismiss: () => void;
}

/** Tells the user that two versions of a drawing were kept. */
export function ConflictNotice({ conflict, onOpenCopy, onDismiss }: Props) {
  return (
    <div className="notice" role="alert">
      <span>
        "{drawingName(conflict.path)}" changed on disk while you had unsaved edits. That version is shown now.
        Yours was saved as "{drawingName(conflict.copy)}".
      </span>
      <button onClick={onOpenCopy}>Open my version</button>
      <button onClick={onDismiss}>Dismiss</button>
    </div>
  );
}
