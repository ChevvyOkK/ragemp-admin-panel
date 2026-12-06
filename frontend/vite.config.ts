import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { cspPlugin } from './csp';

export default defineConfig({
  plugins: [vue(), tailwindcss(), cspPlugin()],
  // `vite preview` serves the production build (with its CSP) for the real-backend E2E run.
  preview: {
    port: 4173,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
    },
  },
});
