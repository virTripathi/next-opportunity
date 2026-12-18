import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@nextop/shared-types/url': resolve(__dirname, '../../packages/shared-types/src/url.ts'),
      '@nextop/shared-types': resolve(__dirname, '../../packages/shared-types/src/index.ts'),
    },
  },
  build: {
    emptyOutDir: false,
    outDir: 'dist',
    lib: {
      entry: resolve(__dirname, 'src/content/index.ts'),
      name: 'ContentScript',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
  },
});
