/**
 * Service Worker – Portfolio 212
 * Strategie: cache-first pro statické assety, network-first pro API.
 */

const CACHE_VERSION = 'v2';
const STATIC_CACHE = `p212-static-${CACHE_VERSION}`;
const API_CACHE = `p212-api-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/styles/main.css',
  '/src/app.js',
  '/src/api.js',
  '/src/etf.js',
  '/src/charts.js',
  '/icons/icon-192.svg',
  '/icons/icon-512.svg',
  '/icons/icon-maskable.svg',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
];

// Instalace – předcacheujeme statické assety
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// Aktivace – smažeme staré cache
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== STATIC_CACHE && k !== API_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Fetch – rozlišujeme statické assety vs API
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignorujeme non-GET, chrome-extension, etc.
  if (request.method !== 'GET') return;
  if (!url.protocol.startsWith('http')) return;

  const isApiCall =
    url.hostname.includes('trading212.com') ||
    url.hostname.includes('workers.dev') ||
    (url.hostname === self.location.hostname && url.pathname.startsWith('/api'));

  const isEtfData =
    url.hostname.includes('ishares.com') ||
    url.hostname.includes('vanguard') ||
    url.hostname.includes('invesco') ||
    url.searchParams.has('url'); // generic proxy

  if (isApiCall || isEtfData) {
    event.respondWith(networkFirst(request, API_CACHE, 30 * 60 * 1000)); // 30 min TTL
  } else {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
  }
});

// Cache-first: vrátí cache, nebo stáhne a uloží
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return offlineFallback(request);
  }
}

// Network-first: zkusí síť, při chybě vrátí cache
async function networkFirst(request, cacheName, maxAge = Infinity) {
  const cache = await caches.open(cacheName);

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cloned = response.clone();
      // Uložíme s timestampem
      const headers = new Headers(cloned.headers);
      headers.set('sw-cached-at', Date.now().toString());
      const cachedResponse = new Response(await cloned.arrayBuffer(), {
        status: cloned.status,
        statusText: cloned.statusText,
        headers,
      });
      cache.put(request, cachedResponse);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) {
      const cachedAt = parseInt(cached.headers.get('sw-cached-at') || '0', 10);
      if (Date.now() - cachedAt < maxAge) {
        // Přidáme hlavičku indikující offline data
        const headers = new Headers(cached.headers);
        headers.set('x-sw-offline', 'true');
        return new Response(await cached.arrayBuffer(), {
          status: cached.status,
          statusText: cached.statusText,
          headers,
        });
      }
    }
    return offlineFallback(request);
  }
}

function offlineFallback(request) {
  const url = new URL(request.url);
  if (request.headers.get('Accept')?.includes('text/html') || url.pathname === '/') {
    return caches.match('/index.html');
  }
  return new Response(
    JSON.stringify({ error: 'Offline – data nejsou k dispozici', offline: true }),
    {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'x-sw-offline': 'true' },
    }
  );
}

// Příjem zpráv z hlavního vlákna (např. force refresh)
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'CLEAR_CACHE') {
    caches.delete(API_CACHE).then(() => {
      event.ports[0]?.postMessage({ ok: true });
    });
  }
});
