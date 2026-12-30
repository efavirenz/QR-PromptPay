/* ==========================================================================
   QR & PromptPay PWA — Service Worker
   - Pre-caches the app shell so the app opens and works fully offline.
   - Uses RELATIVE paths only, so it works from a GitHub Pages sub-path
     such as https://<user>.github.io/<repo>/.
   - The cache name comes from js/version.js. To release a new version, bump
     APP_VERSION there: browsers see that this worker changed, install the new
     files and the "vX.Y" button in the app can switch to them.
   ========================================================================== */
importScripts('./js/version.js');

const SCOPE_PATH = new URL(self.registration.scope).pathname;
const SCOPE_KEY = 'qr-generator:' + SCOPE_PATH + ':';
const CACHE_NAME = SCOPE_KEY + 'v' + self.APP_VERSION;

const APP_SHELL = [
  './index.html',
  './css/style.css',
  './js/version.js',
  './js/app.js',
  './js/vendor/qrcode.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // Cache-bust edge CDN with ?v= and cache: 'reload' so a new version never gets assembled out of stale edge copies
      .then((cache) => cache.addAll(APP_SHELL.map((url) => {
        const bustUrl = url + (url.indexOf('?') === -1 ? '?v=' : '&v=') + self.APP_VERSION;
        return new Request(bustUrl, { cache: 'reload' });
      })))
      // If one asset fails, addAll rejects atomically. Remove the partial cache so a
      // later retry starts clean, and tell open pages so they can stop waiting.
      .catch((err) => caches.delete(CACHE_NAME).catch(() => {})
        .then(() => self.clients.matchAll({ includeUncontrolled: true }))
        .then((clients) => clients.forEach((client) => client.postMessage({ type: 'INSTALL_FAILED' })))
        .then(() => { throw err; }))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(SCOPE_KEY) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// The page can ask a waiting worker to take over right away, or ask the active
// worker which version it is running (prevents multi-tab update hangs).
self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'GET_VERSION') {
    const reply = { type: 'VERSION', version: self.APP_VERSION };
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage(reply);
    } else if (event.source && event.source.postMessage) {
      event.source.postMessage(reply);
    }
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // never touch third-party requests
  if (url.searchParams.has('_vc')) return;           // the app's "check for updates" probe must hit the network

  // Navigations use Cache-First from precached ./index.html so HTML, CSS and JS always
  // come from the same cache generation; updates arrive cleanly via the version button
  // or next cold start. Shell assets use Cache-First with ignoreSearch for ?v= params.
  if (request.mode === 'navigate') {
    if (url.pathname !== SCOPE_PATH && url.pathname !== SCOPE_PATH + 'index.html') return;
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match('./index.html', { ignoreSearch: true })
          .then((cached) => cached || fetch(request))
      )
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request, { ignoreSearch: true }).then((cached) => cached || fetch(request))
    )
  );
});
