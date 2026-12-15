/* Versi ONLINE: service worker network-only (tanpa cache) — hanya agar aplikasi bisa di-install.
   Data selalu dari server; tidak ada mode offline. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* teruskan ke jaringan apa adanya */ });