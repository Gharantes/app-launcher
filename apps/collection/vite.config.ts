import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// O electron/dev.js espera esta porta.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
});
