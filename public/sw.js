/* Service worker: lưu giao diện để mở nhanh; dữ liệu luôn lấy từ máy chủ (không cache /api) */
const CACHE = 'doe-quote-shell-v3';
const SHELL = ['/', '/index.html', '/admin.html', '/manifest.webmanifest', '/admin.webmanifest', '/qrcode.js', '/icon-192.png', '/icon-admin-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || caches.match('/index.html'))));
});
