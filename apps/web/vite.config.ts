/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import path from 'path';

const spaHtmlProxy = {
  target: 'http://127.0.0.1:3000',
  bypass: (req: { headers?: { accept?: string } }) =>
    req.headers?.accept?.includes('text/html') ? '/index.html' : undefined,
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@runglane/shared-types': path.resolve(__dirname, '../../packages/shared-types/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/auth': spaHtmlProxy,
      '/profile': spaHtmlProxy,
      '/preferences': spaHtmlProxy,
      '/documents': 'http://127.0.0.1:3000',
      '/search': 'http://127.0.0.1:3000',
      '/jobs': spaHtmlProxy,
      '/outreach': spaHtmlProxy,
      '/locations': 'http://127.0.0.1:3000',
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
