// Service worker — Verifica Ricetta
// Cache-first per asset statici (app + DB FOFI), bypass per API esterne.
// Bumpare CACHE_NAME ad ogni deploy per invalidare la cache vecchia.
const CACHE_NAME = 'verifica-ricetta-build211';
const ASSETS = [
  './',
  './index.html',
  './banca-dati.html',
  './farmaci.html',
  './farmaci-core.js',
  './fofi-db.js',
  './fofi-match.js',
  './fofi-dispatch.js',
  './fofi-xlsx.js',
  './scanner-cartella.js',
  './canale-eparine.js',
  './dpc-core.js',
  './dpc-liguria.js',
  './controlli-ricetta.js',
  './regole-core.js',
  './regole-prescrizione.js',
  './veterinari-core.js',
  './veterinari-db.json',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-180.png'
];

self.addEventListener('install', e => {
  // cache: 'reload' = sempre dalla rete, mai dalla cache HTTP del browser
  // (GitHub Pages: max-age=600). Senza, una build nuova poteva finire in cache
  // con un fofi-match.js / fofi-db.js vecchio di qualche minuto.
  e.waitUntil(
    caches.open(CACHE_NAME).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Bypass: API Anthropic e qualsiasi altra origine esterna
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(resp => {
        if (resp.ok && resp.type === 'basic') {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        }
        return resp;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
