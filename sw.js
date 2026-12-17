// sw.js: makes the Family Fund dashboard installable and usable offline.
// - The app shell (page, icons, fonts) is cached so the app opens fast and works with no signal.
// - data.json is always fetched fresh first; if the network fails, the last copy is shown
//   and the page labels it as cached.
// Bump VERSION whenever index.html, the icons or this file change, so phones pick up the new copy.
const VERSION = 'v5';

// Pop-up reminders (OneSignal). Wrapped so the app still works offline if the CDN can't be reached.
try { importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js'); } catch (e) { /* push unavailable */ }
const SHELL_CACHE = `fund-shell-${VERSION}`;
const DATA_CACHE = 'fund-data';
const FONT_CACHE = 'fund-fonts';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k.startsWith('fund-shell-') && k !== SHELL_CACHE)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

// data.json: network first, fall back to the last good copy (tagged so the page can say "cached").
async function dataFirst(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const res = await fetch(request, { cache: 'no-store' });
    if (res.ok) await cache.put('data.json', res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match('data.json');
    if (!cached) throw err;
    const headers = new Headers(cached.headers);
    headers.set('X-From-Cache', '1');
    return new Response(await cached.blob(), { status: 200, headers });
  }
}

// Pages: try the network for up to 3 s so updates show up, else open the cached shell instantly.
async function pageFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await withTimeout(fetch(request), 3000);
    if (res.ok) cache.put('./index.html', res.clone());
    return res;
  } catch (err) {
    return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
  }
}

// Fonts and icons: serve from cache, refresh in the background.
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then(res => {
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  }).catch(() => cached);
  return cached || network;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === location.origin && url.pathname.endsWith('/data.json')) {
    event.respondWith(dataFirst(req));
  } else if (req.mode === 'navigate') {
    event.respondWith(pageFirst(req));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(req, FONT_CACHE));
  } else if (url.origin === location.origin) {
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
  }
});
