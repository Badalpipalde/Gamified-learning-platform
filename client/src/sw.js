import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute, matchPrecache } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

// Take control cleanly once activated (only after explicit user confirmation on update)
clientsClaim();
cleanupOutdatedCaches();

// Precache Vite-built app shell & static assets
precacheAndRoute(self.__WB_MANIFEST);

// Activate new service worker immediately only when user confirms update prompt
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Handle SPA navigation requests offline -> precached index.html, fallback to /offline.html
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' &&
    !url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/assets/'),
  async ({ request }) => {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        return response;
      }
    } catch {
      // Offline: fall back to precached SPA shell
    }
    const appShell = await matchPrecache('/index.html');
    if (appShell) return appShell;

    const offlinePage = await matchPrecache('/offline.html');
    if (offlinePage) return offlinePage;

    return new Response('Offline — please reconnect to load VidyaQuest.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
);

// Fonts (Google Fonts CSS + font files)
registerRoute(
  ({ url }) =>
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'vq-fonts-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// Public static images (never touch /api/ endpoints)
registerRoute(
  ({ request, url }) =>
    request.destination === 'image' &&
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/api/'),
  new StaleWhileRevalidate({
    cacheName: 'vq-images-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  })
);

// NOTE: /api/* requests are intentionally NOT cached by Service Worker HTTP cache.
// Sensitive auth tokens/responses never touch CacheStorage; structured domain data
// persists per-user in IndexedDB (Dexie).

// Background Sync wakeup for Android Chrome when connectivity returns
self.addEventListener('sync', (event) => {
  if (event.tag === 'vq-sync-queue') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'VQ_TRIGGER_SYNC' });
        }
      })
    );
  }
});
