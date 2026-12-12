/**
 * Turns off the editor's online features. Collaboration, share links and the
 * welcome screen's promotions only exist if the app asks for them, which it
 * doesn't; the rest is switched off here or hidden in local-only.css.
 */
import { MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawProps } from "@excalidraw/excalidraw/types";
import "./local-only.css";

export const localOnlyProps = {
  aiEnabled: false,
  // No address may be embedded, so web embeds never load.
  validateEmbeddable: false,
} satisfies ExcalidrawProps;

/** Angle brackets in a frame, for the menu item that adds a code snippet. */
const CodeGlyph = (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
    <path d="m8 8-2 2 2 2m4-4 2 2-2 2" />
  </svg>
);

/** A card with lines of text and a heading, for the menu item that adds a note. */
const NoteGlyph = (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3.5" y="2.5" width="13" height="15" rx="2.5" />
    <path d="M6.5 6.5h5M6.5 10h7M6.5 13h4" />
  </svg>
);

/**
 * The editor's default menu, without its social links. `onExportToFolder`, when
 * given, adds "Export to folder"; `onNewSnippet` and `onNewNote`, when given,
 * add "Code snippet" and "Note".
 */
export function LocalMainMenu({
  onExportToFolder,
  onNewSnippet,
  onNewNote,
}: {
  onExportToFolder?: () => void;
  onNewSnippet?: () => void;
  onNewNote?: () => void;
}) {
  return (
    <MainMenu>
      {onNewSnippet && (
        <>
          <MainMenu.Item icon={CodeGlyph} onSelect={onNewSnippet}>
            Code snippet
          </MainMenu.Item>
          {onNewNote && (
            <MainMenu.Item icon={NoteGlyph} onSelect={onNewNote}>
              Note
            </MainMenu.Item>
          )}
          <MainMenu.Separator />
        </>
      )}
      <MainMenu.DefaultItems.SaveToActiveFile />
      <MainMenu.DefaultItems.Export />
      <MainMenu.DefaultItems.SaveAsImage />
      {onExportToFolder && (
        <MainMenu.Item data-testid="export-to-folder" onSelect={onExportToFolder}>
          Export to folder
        </MainMenu.Item>
      )}
      <MainMenu.DefaultItems.SearchMenu />
      <MainMenu.DefaultItems.Help />
      <MainMenu.DefaultItems.ClearCanvas />
      <MainMenu.Separator />
      <MainMenu.DefaultItems.ToggleTheme />
      <MainMenu.DefaultItems.ChangeCanvasBackground />
    </MainMenu>
  );
}
