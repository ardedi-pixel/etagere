// Étagère — service worker.
// À chaque nouvelle version : changer VERSION ici, APP_VERSION dans js/app.js et version.json.
const VERSION = '2.1.0';
const SHELL_CACHE = `etagere-shell-${VERSION}`;
const VENDOR_CACHE = 'etagere-vendor-tesseract-7.0.0'; // fichiers immuables, conservés d'une version à l'autre
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/db.js', './js/images.js', './js/recognize.js', './js/ocr.js', './js/visuals.js',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png', './assets/apple-touch-icon.png'
];
const VENDOR = [
  './vendor/tesseract/tesseract.min.js', './vendor/tesseract/worker.min.js',
  './vendor/tesseract/lang/fra.traineddata.gz', './vendor/tesseract/lang/eng.traineddata.gz',
  './vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js', './vendor/tesseract/core/tesseract-core-lstm.wasm.js',
  './vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    // Moteur de lecture : en arrière-plan, sans bloquer l'installation.
    const vendor = await caches.open(VENDOR_CACHE);
    Promise.all(VENDOR.map(async u => {
      if (await vendor.match(u)) return;
      const res = await fetch(u, { cache: 'reload' });
      if (res.ok) await vendor.put(u, res);
    })).catch(() => {});
  })());
  self.skipWaiting(); // la nouvelle version prend la main tout de suite
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('etagere-') && k !== SHELL_CACHE && k !== VENDOR_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json')) return; // toujours le réseau

  // Moteur OCR : cache d'abord (fichiers lourds et immuables).
  if (url.pathname.includes('/vendor/')) {
    event.respondWith((async () => {
      const cache = await caches.open(VENDOR_CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  // Application : réseau d'abord (toujours la dernière version), cache si hors ligne ou réseau lent.
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const res = await Promise.race([fetch(req, { cache: 'no-cache' }), timeout(4000)]);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (error) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      throw error;
    }
  })());
});
