import { useState } from "react";

/** Shown over a drawing whose file was removed outside the app. */
export function RemovedNotice({ name, onSaveAgain }: { name: string; onSaveAgain: () => Promise<void> }) {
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
    </div>
  );
}
