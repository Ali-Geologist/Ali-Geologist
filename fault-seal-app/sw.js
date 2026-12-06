/* Offline cache for FaultSeal Pro (PWA). Bump VERSION when files change. */
const VERSION = 'faultseal-v5';
const FILES = ['./', 'index.html', 'css/styles.css', 'js/fsa-core.js', 'js/plots.js', 'js/figures.js', 'js/block3d.js', 'js/report.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'fonts/Geist-Variable.woff2', 'fonts/GeistMono-Variable.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
