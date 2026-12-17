/* sw.js — "service worker": un mic script care stă între aplicație și internet.
   Ține o copie a fișierelor aplicației, ca ea să pornească și fără semnal (pe teren).
   Când schimbi ceva în aplicație, crește numărul din VERSION, altfel telefonul ține versiunea veche. */
const VERSION = 'herbarul-v3';   // v2: iconițe pixelate, iederă, creangă, niveluri noi de siguranță v3 link google maps
const SHELL = ['./', 'index.html', 'store.js', 'decor.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // Șterge copiile vechi (versiunile anterioare ale aplicației).
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                 // cererile spre API-ul Claude (POST) trec neatinse
  const url = new URL(req.url);
  const isFont = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !isFont) return;

  // Întâi încearcă internetul (ca să primești versiunea nouă), iar dacă nu e, ia din cache.
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('index.html')))
  );
});
