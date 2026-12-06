import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// خروجی فرانت در ./dist ساخته می‌شود تا Workers Static Assets آن را سرو کند
// (پیکربندی در wrangler.jsonc). Worker جدا از Vite باندل می‌شود.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
  },
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    // در توسعه، درخواست‌های API به ورکر لوکال (wrangler dev) پروکسی می‌شوند.
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
