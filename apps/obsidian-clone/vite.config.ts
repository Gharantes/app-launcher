import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The page the windows load: served on a fixed port in dev, built into dist/ for the installed app.
export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  // shared/ has no packages of its own.
  resolve: { dedupe: ['react', 'react-dom'] },
  clearScreen: false,
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../../shared'].map((dir) => resolve(dir)) } },
  build: { outDir: '../../dist', emptyOutDir: true, target: 'es2022' }
})
