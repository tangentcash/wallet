import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

export default defineConfig({
  root,
  plugins: [
    react()
  ],
  resolve: {
    alias: [
      { find: 'buffer', replacement: 'buffer/' }
    ],
  },
  define: {
    global: 'globalThis',
    'process.env': {},
  },
  ssr: {
    noExternal: true
  },
  build: {
    ssr: true,
    outDir: 'dist/server',
    emptyOutDir: true,
    target: 'node22',
    minify: true,
    assetsInlineLimit: 100000000,
    copyPublicDir: false,
    rollupOptions: {
      input: {
        server: resolve(root, 'src/core/hydration.tsx'),
        index: resolve(here, 'index.ts'),
        rts: resolve(here, 'rts.ts'),
        worker: resolve(here, 'worker.ts')
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name][extname]'
      }
    }
  }
});
