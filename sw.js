/* Versi ONLINE: service worker caching penuh agar aplikasi memenuhi syarat instal PWA
   (prompt "Install aplikasi" muncul di Chrome/Android seperti versi offline).
   Data API TIDAK pernah di-cache — selalu dari server (real-time). */
const CACHE = 'asi-online-v62';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/db.js',
  './js/master-data.js',
  './js/wilayah-data.js',
  './js/wilayah.js',
  './js/live-track.js',
  './js/app.js',
  './js/vendor/xlsx.full.min.js',
  './js/vendor/jspdf.umd.min.js',
  './js/vendor/jspdf.plugin.autotable.min.js',
  './js/vendor/qrcode.js',
  './js/vendor/leaflet.js',
  './js/vendor/leaflet.css',
  './track.html',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/logo-atn.jpg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  /* API & SSE: selalu jaringan, jangan pernah cache */
  if (url.pathname.startsWith('/api/')) return;

  /* Navigasi: network-first agar update langsung terpakai, fallback cache saat offline */
  if (req.mode === 'navigate' || req.destination === 'document') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  /* File inti aplikasi: NETWORK-FIRST agar update (Owner, fitur baru) langsung terpakai, fallback cache saat offline */
  const core = /(^|\/)(app\.js|db\.js|wilayah\.js|styles\.css|manifest\.webmanifest|track\.html|beranda\.html|profil\.html|index\.html)$/;
  if (core.test(url.pathname)) {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  /* Aset statis lain (vendor/icon/gambar): cache-first (abaikan ?v=), lalu jaringan & simpan */
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })))
  );
});