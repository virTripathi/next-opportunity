/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import path from 'path';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@next-opportunity/shared-types': path.resolve(
        __dirname,
        '../../packages/shared-types/src/index.ts',
      ),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/auth': 'http://127.0.0.1:3000',
      '/profile': 'http://127.0.0.1:3000',
      '/preferences': 'http://127.0.0.1:3000',
      '/documents': 'http://127.0.0.1:3000',
      '/search': 'http://127.0.0.1:3000',
      '/jobs': 'http://127.0.0.1:3000',
      '/outreach': 'http://127.0.0.1:3000',
      '/autofill': 'http://127.0.0.1:3000',
      '/health': 'http://127.0.0.1:3000',
      '/docs': 'http://127.0.0.1:3000',
      '/docs-json': 'http://127.0.0.1:3000',
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
});
