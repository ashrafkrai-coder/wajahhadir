/* Service Worker - Kelab Kelas Kemahiran al-Quran
 * Aset aplikasi utama disimpan untuk sokongan luar talian.
 * Tukar VERSION apabila anda mengemas kini mana-mana fail.
 */
const VERSION = 'v2.5.4'; // UI PWA, prompt pemasangan, skeleton loading dan tukar kamera
const CACHE = `kelab-al-quran-${VERSION}`;

const PRECACHE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './pwa.js',
  './face.js',
  './auth.js',
  './app-core.js',
  './vendor/face-api.esm.js', // Penambahbaikan 1: Tambah dependensi vendor utama
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  // PENTING: JANGAN masukkan './vendor/models/' ke dalam senarai PRECACHE.
  // Fail model wajah (weights) sangat besar (beberapa MB). Memprecache-nya akan 
  // menyebabkan pemasangan Service Worker gagal atau sangat lambat pada rangkaian mudah alih.
  // Model akan dicache secara automatik oleh pelayar apabila ia dimuat turun buat pertama kali.
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // allSettled memastikan kegagalan cache satu fail (cth: ikon hilang) tidak menggagalkan SW
    await Promise.allSettled(PRECACHE.map(async (asset) => {
      try { 
        // Penambahbaikan 2: Paksa pelayan mendapatkan versi terkini semasa pemasangan
        await cache.add(new Request(asset, { cache: 'reload' })); 
      }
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
      .then(() => self.clients.claim()) // Ambil alih klien serta-merta
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  
  // 1. Abaikan permintaan bukan GET (cth: POST ke Google Sheets)
  if (req.method !== 'GET') return;
  
  const url = new URL(req.url);
  
  // 2. Abaikan permintaan lintas asal (cross-origin). 
  // Biarkan logik rangkaian frontend (app.js) menguruskan keadaan luar talian untuk API.
  if (url.origin !== self.location.origin) return; 
  
  // 3. Abaikan permintaan julat (range requests). Ini SANGAT PENTING untuk elemen <video> 
  // dalam face.js, jika tidak, strim kamera akan terganggu atau gagal.
  if (req.headers.has('range')) return;

  // 4. Ikon dan imej statik utamakan cache (lebih pantas)
  if (url.pathname.includes('/icons/') || url.pathname.endsWith('.png') || url.pathname.endsWith('.svg')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  
  // 5. Navigasi dan aset aplikasi utama sentiasa cuba dapatkan versi terkini dahulu (network-first)
  event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(req, res.clone());
    }
    return res;
  } catch (error) {
    return new Response('Aset tidak ditemui dalam cache atau rangkaian.', { status: 404 });
  }
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      // Simpan salinan baharu ke cache untuk kegunaan luar talian akan datang
      await cache.put(req, res.clone());
      return res;
    }
  } catch (error) {
    console.warn('[PWA] Rangkaian gagal, menggunakan cache:', req.url);
  }

  // Jika rangkaian gagal, cuba dapatkan dari cache
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  
  // Fallback khas untuk navigasi halaman (jika pengguna buka aplikasi semasa offline)
  if (req.mode === 'navigate') {
    const fallback = await cache.match('./index.html');
    if (fallback) return fallback;
  }
  
  return new Response('Aplikasi berada di luar talian dan halaman ini belum dicache.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}
