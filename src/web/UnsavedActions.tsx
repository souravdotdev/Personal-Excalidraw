import { ConfirmButton } from "./forms";

export interface Unsaved {
  /** Gives the user the unsaved version as a file, through the browser. */
  onDownload: () => void;
  /** Throws the unsaved changes away and shows what is on disk. */
  onDiscard: () => void;
}

/** The ways out when the open drawing can't be saved. */
export function UnsavedActions({ onDownload, onDiscard }: Unsaved) {
  return (
    <>
      <button onClick={onDownload}>Download a copy</button>
      <ConfirmButton label="Discard changes" confirmLabel="Yes, discard them" onConfirm={onDiscard} />
    </>
  );
}
