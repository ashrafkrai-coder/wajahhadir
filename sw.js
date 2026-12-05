/* Service Worker - Kelab Kelas Kemahiran al-Quran
 * Aset aplikasi utama disimpan untuk sokongan luar talian.
 * Tukar VERSION apabila anda mengemas kini mana-mana fail.
 */
const VERSION = 'v2.4.0';
const CACHE = `kelab-al-quran-${VERSION}`;

const PRECACHE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './face.js',
  './auth.js',
  './app-core.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(PRECACHE.map(async (asset) => {
      try { await cache.add(asset); }
      catch (error) { console.warn('[PWA] Cache gagal:', asset, error); }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Google Sheet dll. tidak disentuh
  if (req.headers.has('range')) return;

  // Ikon ialah aset statik yang tidak berubah.
  if (url.pathname.includes('/icons/')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  // Navigasi dan aset aplikasi utama sentiasa cuba versi terkini dahulu.
  event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res && res.ok) (await caches.open(CACHE)).put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      await cache.put(req, res.clone());
      return res;
    }
  } catch (error) {
    console.warn('[PWA] Rangkaian gagal, gunakan cache:', req.url, error);
  }

  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  if (req.mode === 'navigate') {
    const fallback = await cache.match('./index.html');
    if (fallback) return fallback;
  }
  return new Response('Luar talian dan tiada salinan cache.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}
