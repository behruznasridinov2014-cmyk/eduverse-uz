const CACHE_NAME = 'eduverse-uz-shell-v4';
// Answers of the school pages (timetable, journal, homework…) for weak school internet.
// They belong to the signed-in person: the app deletes this cache on sign-out or another sign-in.
const API_CACHE = 'eduverse-api-v1';
const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];
// Never kept: sign-in, live lesson traffic, notifications and anything public or private-sensitive.
const API_SKIP = /^\/api\/(auth|qr|health|public|cron|ice-servers|lesson-rooms|lessons\/live|live|me\/notifications|me\/sessions|me\/telegram|admin)/;
const NETWORK_WAIT_MS = 6000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_NAME && key !== API_CACHE).map((key) => caches.delete(key)),
    )),
  );
  self.clients.claim();
});

/** The network first; when it fails or is too slow and a saved answer exists, the saved one. */
function apiNetworkFirst(request) {
  const network = fetch(request).then((response) => {
    if (response.ok && (response.headers.get('content-type') || '').includes('application/json')) {
      const copy = response.clone();
      void caches.open(API_CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  });
  const slow = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT_MS)).then(() => caches.match(request, { cacheName: API_CACHE }));
  return Promise.race([network, slow.then((saved) => saved || network)])
    .catch(() => caches.match(request, { cacheName: API_CACHE }).then((saved) => saved || Response.error()));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api')) {
    if (API_SKIP.test(url.pathname)) return;
    event.respondWith(apiNetworkFirst(request));
    return;
  }

  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request).then((response) => response || caches.match('/index.html') || caches.match('/'))),
  );
});
