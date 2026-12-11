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

/** The editor's default menu, without its social links. */
export function LocalMainMenu() {
  return (
    <MainMenu>
      <MainMenu.DefaultItems.LoadScene />
      <MainMenu.DefaultItems.SaveToActiveFile />
      <MainMenu.DefaultItems.Export />
      <MainMenu.DefaultItems.SaveAsImage />
      <MainMenu.DefaultItems.SearchMenu />
      <MainMenu.DefaultItems.Help />
      <MainMenu.DefaultItems.ClearCanvas />
      <MainMenu.Separator />
      <MainMenu.DefaultItems.ToggleTheme />
      <MainMenu.DefaultItems.ChangeCanvasBackground />
    </MainMenu>
  );
}
