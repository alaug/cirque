const CACHE_PREFIX = `cirque-${self.registration.scope}-`;
// Bump this version whenever a cached file changes. Updates wait for all app tabs to close.
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const APP_FILES = [
  './',
  'index.html',
  'style.css',
  'game.js',
  'pwa.js',
  'manifest.webmanifest',
  'cirque-spiral.svg',
  'cirque-spiral-neon-icon.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png'
].map(file => new URL(file, self.registration.scope).href);
const INDEX_URL = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const assetUrl = `${url.origin}${url.pathname}`;
  const cacheUrl = event.request.mode === 'navigate' ? INDEX_URL : assetUrl;
  if (!APP_FILES.includes(cacheUrl)) return;
  event.respondWith(caches.open(CACHE_NAME).then(async cache => {
    const cached = await cache.match(cacheUrl);
    return cached || fetch(event.request);
  }));
});
