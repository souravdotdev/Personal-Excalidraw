// The version history of the drawings: a notice when it isn't working.
import { useEffect, useState } from "react";
import { readHistoryStatus } from "./api";

/** How often the server is asked whether the history works. */
const STATUS_POLL_MS = 5000;

/** Says so when versions aren't being kept. Saving goes on regardless. */
export function HistoryNotice() {
  const [problem, setProblem] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();

  useEffect(() => {
    let timer: number;
    let stopped = false;
    async function poll() {
      try {
        setProblem((await readHistoryStatus()).problem);
      } catch {
        // The server may be restarting; the next poll asks again.
      }
      if (!stopped) timer = window.setTimeout(poll, STATUS_POLL_MS);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  if (!problem || problem === dismissed) return null;
  return (
    <div className="notice" role="alert">
      <span>{problem}</span>
      <button onClick={() => setDismissed(problem)}>Dismiss</button>
    </div>
  );
}
