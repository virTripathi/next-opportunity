import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/auth': 'http://127.0.0.1:3000',
      '/profile': 'http://127.0.0.1:3000',
      '/preferences': 'http://127.0.0.1:3000',
      '/documents': 'http://127.0.0.1:3000',
      '/search': 'http://127.0.0.1:3000',
      '/health': 'http://127.0.0.1:3000',
    },
  },
});
