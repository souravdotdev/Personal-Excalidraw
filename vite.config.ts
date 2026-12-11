import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/web",
  plugins: [react()],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    // The editor is large and only ever loaded from localhost.
    chunkSizeWarningLimit: 5000,
  },
});
