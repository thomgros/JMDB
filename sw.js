// Service worker : l'app s'ouvre même sans réseau, et les affiches sont gardées en cache.
const VERSION = 'jmdb-v7';
const SHELL = [
  './', 'index.html', 'css/style.css', 'js/app.js', 'js/store.js', 'js/tmdb.js', 'js/ui.js', 'js/lock.js', 'js/cloud.js', 'js/vendor/firebase.js',
  'fonts/anton.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon-v2.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'jmdb-images').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Affiches TMDB : cache d'abord
  if (url.hostname === 'image.tmdb.org') {
    e.respondWith(
      caches.open('jmdb-images').then(async (c) => {
        const hit = await c.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
        return res;
      })
    );
    return;
  }

  // Fichiers de l'app : réseau d'abord (pour recevoir les mises à jour), cache si hors ligne
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
    );
  }
});
