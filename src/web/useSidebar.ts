import { useState } from "react";

const SIDEBAR_KEY = "sidebar-shown";

/**
 * Whether the sidebar is showing. It is remembered across reloads, and starts
 * out showing. Losing it costs nothing (see ADR 0003).
 */
export function useSidebar() {
  const [shown, setShownState] = useState(() => localStorage.getItem(SIDEBAR_KEY) !== "no");

  function setShown(next: boolean) {
    setShownState(next);
    if (next) localStorage.removeItem(SIDEBAR_KEY);
    else localStorage.setItem(SIDEBAR_KEY, "no");
  }

  return [shown, setShown] as const;
}
