import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

/**
 * گام ۸ — خروجی dist/sw.js با جایگزینی نسخهٔ package.json؛
 * نام کش Service Worker به نسخه گره می‌خورد تا هر استقرار کش قبل را پاک کند.
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker-version',
    closeBundle() {
      const pkg = JSON.parse(readFileSync(`${rootDir}package.json`, 'utf8')) as { version: string };
      const sw = readFileSync(`${rootDir}src/sw.js`, 'utf8').replaceAll('__APP_VERSION__', pkg.version);
      writeFileSync(`${rootDir}dist/sw.js`, sw);
    },
  };
}

// خروجی فرانت در ./dist ساخته می‌شود تا Workers Static Assets آن را سرو کند
// (پیکربندی در wrangler.jsonc). Worker جدا از Vite باندل می‌شود.
export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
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
