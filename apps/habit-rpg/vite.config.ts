import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// electron/dev.js expects this port.
export default defineConfig({
  plugins: [react()],
  // shared/ has no packages of its own.
  resolve: { dedupe: ["react", "react-dom"] },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: [".", "../../shared"].map((dir) => resolve(dir)) },
  },
  build: {
    target: "es2021",
  },
});
