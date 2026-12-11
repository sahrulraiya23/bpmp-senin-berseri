/**
 * Service Worker untuk PWA Senin Berseri - BPMP Prov. Sulawesi Tenggara
 */

const CACHE_NAME = 'senin-berseri-pwa-v6';
const STATIC_ASSETS = [
  '/',
  '/pegawai',
  '/manifest.json?v=3',
  '/icons/tutwurihandayani.png',
  '/pwa-install.js?v=2.1',
  '/css/theme-bpmp.css?v=2.2',
  '/css/tokens.css?v=3.2',
  '/css/navbar-public.css?v=2.1',
  '/fonts/atkinson-hyperlegible-next-latin.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(err => {
        console.warn('SW pre-cache notice:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Hanya tangani GET requests dan lewati semua panggilan /api/, /admin, /superadmin agar data selalu live/realtime
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin') || url.pathname.startsWith('/superadmin')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        return new Response('Offline: Halaman tidak tersedia tanpa koneksi internet.', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: new Headers({ 'Content-Type': 'text/plain; charset=utf-8' })
        });
      })
  );
});
