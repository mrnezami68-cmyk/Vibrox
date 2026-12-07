import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// فونت‌های استاندارد گوگل به‌صورت لوکال (از پکیج‌های Fontsource، بدون CDN)
import '@fontsource/vazirmatn/400.css';
import '@fontsource/vazirmatn/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/700.css';

import './styles.css';
import App from './App';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('root element not found');

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// گام ۸ — PWA: ثبت Service Worker فقط در ساخت نهایی (توسعه دست‌نخورده می‌ماند)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
