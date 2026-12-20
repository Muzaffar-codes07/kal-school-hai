// Network first. Never cache plans, evidence, query strings or third-party responses.
const base = new URL('./', self.location.href);
const cacheName = 'ksh-shell-v4';
const shell = ['index.html', 'styles.css', 'app.js', 'manifest.json', 'img/favicon.svg', 'img/apple-touch-icon.png', 'img/logo.svg'];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  const page = await fetch(new URL('index.html', base), { cache: 'no-store' });
  if (!page.ok) throw new Error('School page unavailable');
  const modules = [...(await page.text()).matchAll(/rel="modulepreload" href="([\w-]+\.js)"/g)].map(m => m[1]);
  await cache.addAll([...shell, ...modules].map(path => new URL(path, base).href));
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('ksh-shell-') && key !== cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(base.href)) return;
  const path = url.pathname.slice(base.pathname.length) || 'index.html';
  if (!shell.includes(path) && !/^[\w-]+\.js$/.test(path)) return;
  const key = new URL(path, base).href;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (response.ok && !url.search && !response.redirected) await cache.put(key, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      const cached = await cache.match(key);
      if (cached) return cached;
      throw error;
    }
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL('./#family', base).href));
});
