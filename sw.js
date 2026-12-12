// Počítadlo piv — offline support.
// The app's own code (page, css/, js/) is fetched from the network first, so the page and its scripts always
// update together, with the cached copy as a fallback offline. Icons, the manifest and the QR libraries come
// from the cache first.
importScripts('js/version.js');                 // BUILD = { v, date }: one place for the version
const CACHE = 'pocitadlo-piv-v' + BUILD.v;
const APP = ['./', './index.html', './css/style.css', './js/version.js',
             './js/core.js', './js/render.js', './js/charts.js', './js/actions.js',
             './js/share.js', './js/history.js', './js/table.js', './js/app.js'];
const FILES = APP.concat(['./manifest.webmanifest', './icon.svg',
               './icon-192.png', './icon-512.png', './maskable-512.png', './icon-180.png',
               './qrcode.js', './jsqr.js']);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// cache: 'no-cache' asks the server every time (GitHub Pages would otherwise let the browser reuse a file
// for 10 minutes), so a new version never runs with some of the old scripts.
const networkFirst = (req, key) => fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
  .then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return res; })
  .catch(() => caches.match(key));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req, './index.html')); return; }
  if (/\/(css|js)\/[^/]+$/.test(url.pathname)) { e.respondWith(networkFirst(req, req)); return; }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
