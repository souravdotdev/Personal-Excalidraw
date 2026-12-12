// Keeps the editor's library in the drawings folder rather than in the browser.
import type { useHandleLibrary } from "@excalidraw/excalidraw";
import { readLibrary, saveLibrary } from "./api";

/**
 * Options for `useHandleLibrary`. Before each save it reads the file again and
 * applies only what changed here, so if the file can't be read, nothing is
 * written over it.
 */
export const libraryOptions = {
  adapter: {
    async load() {
      const { libraryItems } = JSON.parse(await readLibrary());
      return { libraryItems };
    },
    async save({ libraryItems }) {
      await saveLibrary(JSON.stringify({ type: "excalidrawlib", version: 2, source: location.origin, libraryItems }));
    },
  },
  // No importing libraries from links to other sites.
  validateLibraryUrl: () => false,
} satisfies Omit<Extract<Parameters<typeof useHandleLibrary>[0], { adapter: unknown }>, "excalidrawAPI">;
