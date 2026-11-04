// Minimal service worker: it makes the app installable and keeps the page shell for a quick start.
// Live data is never cached: /api, /ws, /auth, /login and /version always go to the network.
const SHELL = 'mapper-shell-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/icons/icon-192.png']).catch(() => {}))); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/^\/(api|ws|auth|login|version)(\/|$)/.test(u.pathname)) return;           // live data and sign-in: network only
  if (e.request.mode === 'navigate') {                                            // pages: network first, cached copy when offline
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(SHELL).then((s) => s.put('/', c)); return r; }).catch(() => caches.match('/').then((r) => r || Response.error())));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {   // built assets have hashed names: cache first
    if (r.ok && /\.(js|css|png|svg|woff2?)$/.test(u.pathname)) { const c = r.clone(); caches.open(SHELL).then((s) => s.put(e.request, c)); }
    return r;
  })));
});
