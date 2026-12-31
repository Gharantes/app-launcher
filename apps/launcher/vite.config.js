import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The page, built into dist/. Its paths are relative, as the window opens it as a file.
export default defineConfig({
  plugins: [react()],
  // shared/ has no packages of its own.
  resolve: { dedupe: ["react", "react-dom"] },
  root: "src/page",
  base: "./",
  clearScreen: false,
  // Icons stay files: the page's policy blocks inlined ones.
  build: { outDir: "../../dist", emptyOutDir: true, target: "esnext", assetsInlineLimit: 0 },
});
