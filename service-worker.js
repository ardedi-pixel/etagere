// Étagère — service worker.
// Publier une version : changer VERSION ici et APP_VERSION dans js/app.js (le test vérifie l'accord).
//
// L'app s'ouvre toujours depuis l'appareil : instantané, même sans réseau, et jamais
// de mélange entre deux versions. Une nouvelle version se télécharge en entier en arrière-plan,
// puis attend que l'utilisateur touche « Mettre à jour » (ou la prochaine ouverture complète).
const VERSION = '3.0.0';
const SHELL_CACHE = `etagere-shell-${VERSION}`;
const VENDOR_CACHE = 'etagere-vendor-tesseract-7.0.0'; // immuable, conservé d'une version à l'autre
const SHELL = [
  './index.html', './styles.css', './manifest.webmanifest', './assets/fonts/bricolage.woff2',
  './js/theme.js', './js/app.js', './js/ui.js', './js/store.js', './js/db.js', './js/model.js', './js/backup.js',
  './js/home.js', './js/library.js', './js/detail.js', './js/form.js', './js/covers.js', './js/imports.js', './js/draft.js',
  './js/journal.js', './js/compare.js', './js/settings.js', './js/lookup.js', './js/images.js', './js/recognize.js', './js/ocr.js', './js/crop.js',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/apple-touch-icon.png'
];

// Le moteur de lecture existe en trois variantes ; ne télécharger que celle que l'appareil utilise.
const wasm = (...tail) => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, ...tail])); } catch { return false; } };
const relaxedSimd = () => wasm(15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11);
const simd = () => wasm(10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);
const vendorFiles = () => [
  'tesseract.min.js', 'worker.min.js', 'lang/fra.traineddata.gz', 'lang/eng.traineddata.gz',
  `core/tesseract-core-${relaxedSimd() ? 'relaxedsimd-' : simd() ? 'simd-' : ''}lstm.wasm.js`
].map(f => `./vendor/tesseract/${f}`);

async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(SHELL.map(async url => {
    const res = await fetch(`${url}?v=${VERSION}`, { cache: 'reload' });
    if (!res.ok) throw new Error(`${url} : ${res.status}`);
    await cache.put(url, new Response(res.body, { headers: res.headers })); // sans le « ?v= » dans l'adresse
  }));
  // Les versions ≤ 2.1 chargeaient l'app depuis le réseau : les remplacer sans attendre.
  const legacy = (await caches.keys()).some(k => k === 'etagere-v2.0.0' || k === 'etagere-shell-2.1.0');
  if (legacy) await self.skipWaiting();
}

async function cacheVendor() {
  const cache = await caches.open(VENDOR_CACHE);
  for (const url of vendorFiles()) {
    if (await cache.match(url)) continue;
    const res = await fetch(url);
    if (res.ok) await cache.put(url, res);
  }
}

self.addEventListener('install', event => event.waitUntil(cacheShell()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith('etagere-') && k !== SHELL_CACHE && k !== VENDOR_CACHE).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
  if (event.data === 'cacheVendor') event.waitUntil(cacheVendor().catch(() => {}));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const vendor = url.pathname.includes('/vendor/');
  event.respondWith((async () => {
    const cache = await caches.open(vendor ? VENDOR_CACHE : SHELL_CACHE);
    const key = req.mode === 'navigate' && !/\.\w+$/.test(url.pathname) ? './index.html' : req;
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (vendor && res.ok) event.waitUntil(cache.put(req, res.clone()));
    return res;
  })());
});
