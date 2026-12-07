/**
 * گام ۸ — Service Worker پوستهٔ PWA.
 * - صفحه‌ها (navigate): network-first با فالبک به کش «/» (آفلاین = پوستهٔ برنامه)
 * - /assets/*: cache-first (فایل‌های هش‌دار immutable — کهنه‌شدن خودبه‌خود باطل)
 * - /api/*: هرگز کش نمی‌شود (دادهٔ تازه و امنیت نشست)
 * نام کش با نسخهٔ package.json در زمان build؛ کش‌های نسخهٔ قبل در activate پاک می‌شوند.
 */
const VERSION = '__APP_VERSION__';
const CACHE = `sc-shell-${VERSION}`;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('sc-shell-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) {
          const cache = await caches.open(CACHE);
          cache.put(req, res.clone());
        }
        return res;
      })(),
    );
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          if (res.ok && url.pathname === '/') {
            const cache = await caches.open(CACHE);
            cache.put('/', res.clone());
          }
          return res;
        } catch {
          const cached = (await caches.match('/')) || (await caches.match(req));
          if (cached) return cached;
          return new Response('offline', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })(),
    );
  }
});
