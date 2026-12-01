// Počítadlo piv — offline support.
// The page itself is fetched from the network first (so updates arrive), with the cached copy as a fallback;
// icons and the manifest come from the cache first.
const CACHE = 'pocitadlo-piv-v4';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg',
               './icon-192.png', './icon-512.png', './maskable-512.png', './icon-180.png',
               './trystero.js', './qrcode.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req)
      .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); return res; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
