'use strict';
const CACHE = 'gv-shell-20261207';
const SHELL = ['./', 'assets/icon.svg', 'assets/icon-maskable.svg', 'manifest.webmanifest'];
const OFFLINE = '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GameVault</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:.6rem;background:#07060a;color:#e4f3ff;font-family:monospace;text-align:center;padding:1rem"><h1>GameVault</h1><p>Connexion Internet indisponible.</p><p>Reconnecte-toi puis recharge la page.</p></body></html>';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function safeToCache(response, isPage) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const type = response.headers.get('content-type') || '';
  if (!isPage) return !type.includes('text/html');
  const text = await response.clone().text();
  return !text.includes('aes.js') && text.includes('GameVault');
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  const isPage = request.mode === 'navigate';
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (await safeToCache(response, isPage)) cache.put(isPage ? './' : request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(isPage ? './' : request, { ignoreSearch: false });
      if (cached) return cached;
      if (isPage) return new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      return Response.error();
    }
  })());
});
