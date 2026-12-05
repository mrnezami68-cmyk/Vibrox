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
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
});
