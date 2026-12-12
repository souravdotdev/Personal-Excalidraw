// What the editors a Snippet is written in have in common.
import { useEffect, type KeyboardEvent } from "react";
import { loadFonts } from "./note";

/** The attributes of what is typed into: a text box, called `name`, with none of the browser's own corrections. */
export const textBox = (name: string) => ({
  role: "textbox",
  "aria-label": name,
  "aria-multiline": "true",
  spellcheck: "false",
  autocapitalize: "off",
  autocorrect: "off",
});

/** Loads the card's fonts, which the editors measure and draw in. If they can't be had, others do. */
export const useCardFonts = () => useEffect(() => void loadFonts().catch(() => {}), []);

/** Escape closes the dialog, and is none of the editor's business: it would act on it as well. */
export function leaveEscape(event: KeyboardEvent) {
  if (event.key === "Escape") event.stopPropagation();
}
