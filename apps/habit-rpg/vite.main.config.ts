import { defineConfig } from "vite";

// The background process, built into out/ with what it uses from shared/.
export default defineConfig({
  clearScreen: false,
  build: {
    outDir: "out",
    emptyOutDir: true,
    copyPublicDir: false,
    ssr: true,
    target: "node24",
    rolldownOptions: { input: "electron/main.js", external: ["electron"] },
  },
});
