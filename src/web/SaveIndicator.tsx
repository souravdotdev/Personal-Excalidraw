import { ApiError } from "./api";
import type { SaveStatus } from "./autosave";

export interface SaveState {
  status: SaveStatus;
  error?: unknown;
}

function label({ status, error }: SaveState): string {
  if (status === "saved") return "Saved";
  if (status === "saving") return "Saving…";
  if (error instanceof ApiError && error.code === "stale") {
    return "Failed to save: the file changed on disk. Reload to see that version.";
  }
  return "Failed to save. Retrying…";
}

export function SaveIndicator({ state }: { state: SaveState }) {
  return (
    <div className="save-status" data-testid="save-status" data-status={state.status} role="status">
      {label(state)}
    </div>
  );
}
