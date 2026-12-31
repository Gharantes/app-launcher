import { defineConfig } from "vite";

// electron/dev.js expects this port.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
});
