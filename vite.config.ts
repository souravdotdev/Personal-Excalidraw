import { cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** The app serves the editor's fonts itself; without this it fetches them from a CDN. */
const editorFonts: Plugin = {
  name: "excalidraw-fonts",
  apply: "build",
  async closeBundle() {
    await cp(path("./node_modules/@excalidraw/excalidraw/dist/prod/fonts"), path("./dist/web/fonts"), {
      recursive: true,
    });
  },
};

/** SVG export subsets fonts with code that calls eval, which the app's policy forbids. */
const noFontSubsetting: Plugin = {
  name: "excalidraw-no-font-subsetting",
  enforce: "pre",
  resolveId(source, importer) {
    if (source.endsWith("/subset-shared.chunk.js") && importer?.includes("@excalidraw/excalidraw")) {
      return path("./src/web/no-subset.js");
    }
  },
};

export default defineConfig({
  root: "src/web",
  plugins: [react(), noFontSubsetting, editorFonts],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    // The editor is large and only ever loaded from localhost.
    chunkSizeWarningLimit: 5000,
  },
});
