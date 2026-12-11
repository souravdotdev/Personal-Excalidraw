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

export function SaveIndicator({ state, removed }: { state: SaveState; removed: boolean }) {
  return (
    <div
      className="save-status"
      data-testid="save-status"
      data-status={removed ? "failed" : state.status}
      role="status"
    >
      {removed ? "Not saved: the file was removed" : label(state)}
    </div>
  );
}
