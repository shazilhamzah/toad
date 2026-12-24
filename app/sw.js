/* Keeps a copy of Toad's own files so the app still opens without a connection.
   The phone's version always wins when it answers. Anything private (/api) is never stored.
   The number is in app.js and live.js too (SHELL): raise all three together. */
const CACHE = 'toad-shell-11';
const FILES = ['./', 'app.css', 'icons.js', 'call.js', 'note.js', 'audio.js', 'live.js', 'app.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const fresh = fetch(e.request).then((res) => {
      if (res.ok) e.waitUntil(cache.put(key, res.clone()));
      return res;
    });
    fresh.catch(() => {});
    const saved = await cache.match(key);
    if (!saved) return fresh;
    // Don't leave a blank screen while a phone that is off times out.
    const slow = new Promise((r) => setTimeout(() => r(saved), 3000));
    return Promise.race([fresh.catch(() => saved), slow]);
  })());
});
/* Notifications from Toad */
self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch {}
  // An iPhone takes the permission away if a push ever shows nothing, so this always shows something.
  const show = self.registration.showNotification(n.title || 'New message', { body: n.body || '', tag: n.tag || 'toad', icon: 'icon-192.png', badge: 'icon-192.png', data: { open: n.open || 'chat' } });
  const badge = n.badge && self.navigator.setAppBadge ? self.navigator.setAppBadge(n.badge).catch(() => {}) : null;
  e.waitUntil(Promise.all([show, badge]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const open = (e.notification.data && e.notification.data.open) || 'chat';
  e.waitUntil((async () => {
    const [app] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!app) return self.clients.openWindow('/?open=' + encodeURIComponent(open));
    await app.focus().catch(() => {});
    return app.postMessage({ open });
  })());
});
