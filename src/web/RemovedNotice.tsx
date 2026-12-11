import { useState } from "react";
import { UnsavedActions, type Unsaved } from "./UnsavedActions";

interface Props extends Unsaved {
  name: string;
  onSaveAgain: () => Promise<void>;
}

/** Shown over a drawing whose file was removed outside the app. */
export function RemovedNotice({ name, onSaveAgain, ...unsaved }: Props) {
  const [error, setError] = useState<string>();

  async function saveAgain() {
    setError(undefined);
    try {
      await onSaveAgain();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return (
    <div className="notice" role="alert">
      <span>
        "{name}" was removed from your drawings folder.
        {error && ` Couldn't save it: ${error}`}
      </span>
      <button onClick={saveAgain}>Save again</button>
      <UnsavedActions {...unsaved} />
    </div>
  );
}
