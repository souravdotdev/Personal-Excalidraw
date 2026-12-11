import type { SaveStatus } from "./autosave";

const LABEL: Record<SaveStatus, string> = {
  saved: "Saved",
  saving: "Saving…",
  failed: "Failed to save. Retrying…",
};

export function SaveIndicator({ status }: { status: SaveStatus }) {
  return (
    <div className="save-status" data-testid="save-status" data-status={status} role="status">
      {LABEL[status]}
    </div>
  );
}
