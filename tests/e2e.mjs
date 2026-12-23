// Tests de bout en bout d'Étagère (Chromium + émulation iPhone).
// Lancer : python3 -m http.server 8123 (à la racine du projet), puis
//          NODE_PATH=$(npm root -g) node tests/e2e.mjs
import { createRequire } from 'module';
import assert from 'assert/strict';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://localhost:8123/';
const OUT = process.env.OUT || path.join(here, 'output');
fs.mkdirSync(OUT, { recursive: true });
const fx = f => path.join(here, 'fixtures', f);

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push([true, name]); console.log(`✔ ${name} (${Date.now() - t0} ms)`); }
  catch (e) { results.push([false, name]); console.log(`✘ ${name}\n   ${String(e.message).split('\n').slice(0, 12).join('\n   ')}\n   ${(e.stack || '').split('\n').find(l => l.includes('e2e.mjs')) || ''}`); }
}

const browser = await chromium.launch();
const problems = [];
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => problems.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  return { ctx, page };
}
const items = page => page.$$eval('#grid .card', cards => cards.map(c => ({
  title: c.querySelector('.card-title')?.textContent, cat: c.querySelector('.card-cat')?.textContent,
  sub: c.querySelector('.card-sub')?.textContent || '', img: Boolean(c.querySelector('.cover img')),
  done: c.classList.contains('done'), link: c.querySelector('.link-badge')?.getAttribute('href') || null
})));
const dbCount = page => page.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open('etagere-personnelle'); r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').count(); q.onsuccess = () => { res(q.result); r.result.close(); }; q.onerror = rej; };
}));

const { ctx, page } = await newPage();
await page.goto(BASE);
await page.waitForSelector('#emptyState:not([hidden])');

await test('ajout manuel d’un film, persistance après rechargement', async () => {
  await page.click('#addButton');
  await page.fill('#itemName', 'Dune : deuxième partie');
  await page.fill('#itemCreator', 'Denis Villeneuve');
  await page.click('#saveButton');
  await page.waitForSelector('#itemSheet', { state: 'hidden' });
  let list = await items(page);
  assert.equal(list.length, 1); assert.equal(list[0].title, 'Dune : deuxième partie'); assert.equal(list[0].sub, 'Denis Villeneuve');
  await page.reload(); await page.waitForSelector('#grid .card');
  list = await items(page);
  assert.equal(list.length, 1);
});

await test('titre obligatoire et lien invalide refusés', async () => {
  await page.click('#addButton');
  await page.click('#saveButton');
  assert.match(await page.textContent('#formError'), /titre/);
  await page.fill('#itemName', 'Test lien');
  await page.fill('#itemUrl', 'pas un lien');
  await page.click('#saveButton');
  assert.match(await page.textContent('#formError'), /lien/i);
  await page.fill('#itemUrl', 'www.allocine.fr/film/123');
  await page.click('#saveButton');
  await page.waitForSelector('#itemSheet', { state: 'hidden' });
  const stored = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('etagere-personnelle'); r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').getAll(); q.onsuccess = () => res(q.result.find(i => i.name === 'Test lien')); }; }));
  assert.equal(stored.url, 'https://www.allocine.fr/film/123');
});

await test('doublon signalé avant enregistrement', async () => {
  await page.click('#addButton');
  await page.fill('#itemName', 'dune : DEUXIEME partie');
  await page.click('#saveButton');
  assert.match(await page.textContent('#formError'), /déjà dans ta watchlist/);
  await page.click('#cancelForm');
  assert.equal(await dbCount(page), 2);
});

await test('cocher « terminé » : annulable d’un second toucher, puis change de liste', async () => {
  const check = page.locator('.card', { hasText: 'Dune' }).locator('.check-btn');
  const gone = () => page.waitForFunction(() => ![...document.querySelectorAll('.card-title')].some(t => t.textContent.includes('Dune')), null, { timeout: 4000 });
  await check.click();
  await page.waitForSelector('.card.done');
  assert.match(await page.textContent('[data-status="done"]'), /1/, 'compteur mis à jour tout de suite');
  await check.click(); // annule
  await page.waitForFunction(() => !document.querySelector('.card.done'));
  await page.waitForTimeout(1800);
  assert.ok((await items(page)).some(i => i.title.includes('Dune')), 'toujours dans la liste');
  await check.click();
  await gone();
  await page.click('#statusToggle [data-status="done"]');
  const list = await items(page);
  assert.equal(list.length, 1); assert.ok(list[0].done);
  assert.equal(await page.isVisible('#toast'), false, 'aucun message affiché');
  await check.click();
  await gone();
  await page.click('#statusToggle [data-status="todo"]');
});

await test('modifier : film → livre de philosophie, filtre par sous-catégorie', async () => {
  await page.locator('.card', { hasText: 'Test lien' }).locator('.card-main').first().click();
  await page.waitForSelector('#itemSheet[open]');
  assert.equal(await page.inputValue('#itemName'), 'Test lien');
  await page.click('#typeSwitch [data-type="book"]');
  await page.click('#bookCatChips [data-cat="philosophie"]');
  await page.fill('#itemName', 'L’Éthique');
  await page.fill('#itemCreator', 'Spinoza');
  await page.click('#saveButton');
  await page.waitForSelector('#itemSheet', { state: 'hidden' });
  await page.click('#typeSegments [data-type="book"]');
  await page.click('#bookChips [data-cat="philosophie"]');
  let list = await items(page);
  assert.equal(list.length, 1); assert.equal(list[0].cat, 'Livre · Philosophie');
  assert.equal(await page.isVisible('#bookChips [data-cat="roman"]'), false, 'catégories inutilisées masquées');
  await page.click('#typeSegments [data-type="all"]');
});

await test('import de 4 captures : lecture locale, propositions, recadrage, enregistrement', async () => {
  await page.click('#addButton');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#chooseCaptures')]);
  await chooser.setFiles([fx('film.png'), fx('book.png'), fx('manga.png'), fx('blank.jpg')]);
  await page.waitForSelector('#itemSheet[open]');
  assert.equal(await page.textContent('#queueInfo'), '1 sur 4');

  // 1. Film
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'Interstellar');
  assert.equal(await page.inputValue('#itemCreator'), 'Christopher Nolan');
  assert.equal(await page.getAttribute('#typeSwitch [data-type="film"]', 'aria-checked'), 'true');
  assert.match(await page.textContent('#categoryHint'), /Proposé d’après/);
  // Cadrage proposé : l'affiche seule (lignes 160 à 1600 sur 2556)
  const auto = await page.$eval('#cropBox', b => [b.style.left, b.style.top, b.style.width, b.style.height].map(parseFloat));
  [0, 6.3, 100, 56.3].forEach((v, i) => assert.ok(Math.abs(auto[i] - v) < 2, 'cadrage proposé ' + auto));
  // Recadrage : tracer une zone sur la partie affiche
  await page.click('#cropButton');
  const drag = async (sel, fx, fy) => {
    const stageBox = await page.locator('#mediaStage').boundingBox();
    const h = await page.locator(sel).boundingBox();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(stageBox.x + stageBox.width * fx, stageBox.y + stageBox.height * fy, { steps: 8 });
    await page.mouse.up();
  };
  await drag('#cropBox .handle.se', 0.95, 0.62);
  await drag('#cropBox .handle.nw', 0.05, 0.07);
  await page.click('#cropButton'); // Terminer
  assert.equal(await page.isVisible('#cropBox'), true);
  await page.screenshot({ path: path.join(OUT, 'import-film.png') });
  await page.click('#saveButton');

  // 2. Livre
  await page.waitForFunction(() => document.getElementById('queueInfo').textContent === '2 sur 4');
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'Ainsi Parlait Zarathoustra');
  assert.equal(await page.inputValue('#itemCreator'), 'Friedrich Nietzsche');
  assert.equal(await page.getAttribute('#typeSwitch [data-type="book"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('#bookCatChips [data-cat="philosophie"]', 'aria-checked'), 'true');
  await page.screenshot({ path: path.join(OUT, 'import-book.png') });
  await page.click('#saveButton');

  // 3. Manga : on choisit un autre texte repéré, puis on corrige
  await page.waitForFunction(() => document.getElementById('queueInfo').textContent === '3 sur 4');
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'One Piece');
  assert.equal(await page.getAttribute('#bookCatChips [data-cat="manga"]', 'aria-checked'), 'true');
  await page.fill('#itemName', 'One Piece — tome 105');
  await page.click('#saveButton');

  // 4. Photo sans texte : aucun titre inventé, on ignore
  await page.waitForFunction(() => document.getElementById('queueInfo').textContent === '4 sur 4');
  await page.waitForFunction(() => document.getElementById('analysis').classList.contains('done'), null, { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), '');
  assert.match(await page.textContent('#analysisStatusText'), /Aucun texte lisible/);
  await page.click('#skipButton');
  await page.waitForSelector('#itemSheet', { state: 'hidden' });

  const list = await items(page);
  const titles = list.map(i => i.title);
  for (const t of ['Interstellar', 'Ainsi Parlait Zarathoustra', 'One Piece — tome 105']) assert.ok(titles.includes(t), t);
  assert.ok(list.filter(i => i.img).length >= 3);
  assert.equal(await dbCount(page), 5);
  // Image recadrée : plus large que haute ? (zone tracée ≈ 0.9 × 0.55 d'une capture 1179×2556)
  const dims = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('etagere-personnelle'); r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').getAll(); q.onsuccess = () => { const it = q.result.find(i => i.name === 'Interstellar'); res({ w: it.image.w, h: it.image.h, bytes: it.image.data.byteLength, isAB: it.image.data instanceof ArrayBuffer }); }; }; }));
  assert.ok(dims.isAB, 'image stockée en ArrayBuffer');
  assert.ok(dims.h === 1000 && dims.w / dims.h > 0.65 && dims.w / dims.h < 0.85, 'proportions du recadrage ' + JSON.stringify(dims));
  assert.ok(dims.bytes < 400_000, `image compressée (${dims.bytes} o)`);
  await page.screenshot({ path: path.join(OUT, 'watchlist.png') });
});

await test('wishlist : capture produit, prix détecté, lien jamais inventé, lien collé', async () => {
  await page.click('.tab[data-space="wishlist"]');
  await page.click('#addButton');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#chooseCaptures')]);
  await chooser.setFiles([fx('product.png')]);
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.getAttribute('#typeSwitch [data-type="wishlist"]', 'aria-checked'), 'true');
  assert.match(await page.inputValue('#itemName'), /^Sony WH-1000XM5/);
  assert.equal(await page.inputValue('#itemPrice'), '349,99 €');
  assert.equal(await page.inputValue('#itemUrl'), '', 'aucun lien ne doit être inventé');
  assert.match(await page.textContent('#urlHint'), /amazon\.fr/);
  await page.screenshot({ path: path.join(OUT, 'import-product.png') });
  // Coller depuis le presse-papiers (texte partagé contenant un lien)
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  await page.evaluate(() => navigator.clipboard.writeText('Regarde : https://www.amazon.fr/dp/B09XS7JWHH?ref=abc'));
  await page.click('[data-paste="itemUrl"]');
  await page.waitForFunction(() => document.getElementById('itemUrl').value !== '');
  assert.equal(await page.inputValue('#itemUrl'), 'https://www.amazon.fr/dp/B09XS7JWHH?ref=abc');
  await page.click('#saveButton');
  await page.waitForSelector('#itemSheet', { state: 'hidden' });
  const list = await items(page);
  assert.equal(list.length, 1);
  assert.equal(list[0].link, 'https://www.amazon.fr/dp/B09XS7JWHH?ref=abc');
  assert.match(list[0].sub, /349,99 €/); assert.match(await page.textContent('.link-badge'), /amazon\.fr/);
  assert.match(await page.textContent('#summary'), /349,99/);
  await page.screenshot({ path: path.join(OUT, 'wishlist.png') });
  await page.click('.tab[data-space="watchlist"]');
});

await test('recherche insensible aux accents et à la casse', async () => {
  await page.fill('#searchInput', 'zarathoustra nietzsche');
  assert.deepEqual((await items(page)).map(i => i.title), ['Ainsi Parlait Zarathoustra']);
  await page.fill('#searchInput', 'ETHIQUE');
  assert.deepEqual((await items(page)).map(i => i.title), ['L’Éthique']);
  await page.fill('#searchInput', 'xyzxyz');
  assert.equal(await page.isVisible('#emptyState'), true);
  await page.click('#clearSearch');
  assert.ok((await items(page)).length >= 4);
});

await test('tri A → Z', async () => {
  await page.selectOption('#sortSelect', 'az');
  const titles = (await items(page)).map(i => i.title);
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })));
});

await test('suppression avec annulation', async () => {
  await page.locator('.card', { hasText: 'One Piece' }).locator('.card-main').first().click();
  await page.click('#deleteButton');
  await page.waitForFunction(() => ![...document.querySelectorAll('.card-title')].some(t => t.textContent.includes('One Piece')));
  assert.equal(await dbCount(page), 5);
  await page.click('#toastAction');
  await page.waitForFunction(() => [...document.querySelectorAll('.card-title')].some(t => t.textContent.includes('One Piece')));
  assert.equal(await dbCount(page), 6);
});

let backupPath;
await test('export de la sauvegarde complète (images incluses)', async () => {
  await page.click('#dataButton');
  await page.waitForSelector('#dataSheet[open]');
  assert.match(await page.textContent('#statsList'), /Livres/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportButton')]);
  backupPath = path.join(OUT, dl.suggestedFilename());
  await dl.saveAs(backupPath);
  const data = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert.equal(data.app, 'etagere-personnelle'); assert.equal(data.version, 2);
  assert.equal(data.items.length, 6);
  assert.ok(data.items.filter(i => i.image?.data?.startsWith('data:image/jpeg;base64,')).length >= 4);
  assert.match(await page.textContent('#backupStatus'), /Dernière sauvegarde/);
  await page.screenshot({ path: path.join(OUT, 'data-sheet.png') });
  await page.click('#dataSheet [data-close]');
});

await test('restauration sur un appareil vierge, puis restauration idempotente', async () => {
  const fresh = await newPage();
  await fresh.page.goto(BASE);
  await fresh.page.waitForSelector('#emptyState:not([hidden])');
  await fresh.page.click('#dataButton');
  await fresh.page.setInputFiles('#restoreInput', backupPath);
  await fresh.page.waitForFunction(() => /ajoutée/.test(document.getElementById('dataMessage').textContent));
  assert.match(await fresh.page.textContent('#dataMessage'), /6 fiches ajoutées/);
  assert.equal(await dbCount(fresh.page), 6);
  await fresh.page.setInputFiles('#restoreInput', backupPath);
  await fresh.page.waitForFunction(() => /Tout était déjà là/.test(document.getElementById('dataMessage').textContent));
  await fresh.page.click('#dataSheet [data-close]');
  const list = await items(fresh.page);
  assert.ok(list.filter(i => i.img).length >= 3);
  await fresh.ctx.close();
});

await test('restauration d’une sauvegarde du prototype (format v1)', async () => {
  const fresh = await newPage();
  await fresh.page.goto(BASE);
  const png = 'data:image/png;base64,' + fs.readFileSync(fx('book.png')).toString('base64');
  const v1 = { app: 'etagere-personnelle', version: 1, exportedAt: '2026-01-01T00:00:00Z', items: [
    { id: 'old-1', type: 'book', category: 'science-fiction', name: 'Fondation', creator: 'Asimov', url: '', notes: '', done: false, imageBlob: png, createdAt: 1700000000000, updatedAt: 1700000000000 },
    { id: 'old-2', type: 'wishlist', category: 'wishlist', name: 'Lampe', creator: '', url: 'https://exemple.com/lampe', notes: '', done: false, imageBlob: null, createdAt: 1700000000001, updatedAt: 1700000000001 },
    { id: 'bad', type: 'inconnu', name: 'x' }
  ] };
  const file = path.join(OUT, 'v1.json'); fs.writeFileSync(file, JSON.stringify(v1));
  await fresh.page.click('#dataButton');
  await fresh.page.setInputFiles('#restoreInput', file);
  await fresh.page.waitForFunction(() => /ajoutée/.test(document.getElementById('dataMessage').textContent));
  assert.match(await fresh.page.textContent('#dataMessage'), /2 fiches ajoutées, 1 entrée illisible/);
  await fresh.page.click('#dataSheet [data-close]');
  const list = await items(fresh.page);
  assert.equal(list.length, 1); assert.equal(list[0].cat, 'Livre · Science-fiction'); assert.ok(list[0].img);
  await fresh.ctx.close();
});

await test('migration automatique des données du prototype (images Blob)', async () => {
  const fresh = await newPage();
  await fresh.page.goto(BASE + 'manifest.webmanifest');
  const pngB64 = fs.readFileSync(fx('film.png')).toString('base64');
  await fresh.page.evaluate(b64 => new Promise((res, rej) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const r = indexedDB.open('etagere-personnelle', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onsuccess = () => {
      const tx = r.result.transaction('items', 'readwrite');
      tx.objectStore('items').put({ id: 'proto', type: 'film', category: 'film', name: 'Ancien film', creator: '', url: '', notes: 'du prototype', done: true, imageBlob: new Blob([bytes], { type: 'image/png' }), createdAt: 1, updatedAt: 1 });
      tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = rej;
    };
  }), pngB64);
  await fresh.page.goto(BASE);
  await fresh.page.click('#statusToggle [data-status="all"]');
  await fresh.page.waitForFunction(() => document.querySelector('.card .cover img'));
  const migrated = await fresh.page.evaluate(() => new Promise(res => { const r = indexedDB.open('etagere-personnelle'); r.onsuccess = () => { const q = r.result.transaction('items').objectStore('items').get('proto'); q.onsuccess = () => res({ hasBlob: 'imageBlob' in q.result, ab: q.result.image?.data instanceof ArrayBuffer, w: q.result.image?.w, notes: q.result.notes, done: q.result.done }); }; }));
  assert.deepEqual(migrated, { hasBlob: false, ab: true, w: 461, notes: 'du prototype', done: true });
  await fresh.ctx.close();
});

await test('hors ligne : l’app et la lecture des captures fonctionnent sans réseau', async () => {
  const fresh = await newPage();
  await fresh.page.goto(BASE);
  await fresh.page.evaluate(() => navigator.serviceWorker.ready);
  await fresh.page.reload();
  // Laisser le service worker mettre en cache le moteur OCR.
  const cached = () => fresh.page.evaluate(async () => (await (await caches.open('etagere-vendor-tesseract-7.0.0')).keys()).length);
  for (let i = 0; i < 60 && await cached() < 5; i++) await fresh.page.waitForTimeout(500);
  assert.equal(await cached(), 5);
  await fresh.ctx.setOffline(true);
  await fresh.page.reload();
  await fresh.page.waitForSelector('#emptyState:not([hidden])');
  await fresh.page.click('#addButton');
  const [chooser] = await Promise.all([fresh.page.waitForEvent('filechooser'), fresh.page.click('#chooseCaptures')]);
  await chooser.setFiles([fx('manga.png')]);
  await fresh.page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await fresh.page.inputValue('#itemName'), 'One Piece');
  await fresh.ctx.close();
});

await test('erreur visible dans la fiche ouverte, saisie conservée à l’import, lien ouvrable', async () => {
  await page.click('#addButton');
  await page.fill('#itemNotes', 'conseillé par Léa');
  await page.setInputFiles('#captureInput', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  assert.match(await page.textContent('#formError'), /fichiers image/);
  await page.setInputFiles('#captureInput', [fx('blank.jpg')]);
  await page.waitForSelector('#skipButton:not([hidden])');
  assert.equal(await page.inputValue('#itemNotes'), 'conseillé par Léa');
  assert.equal(await page.isVisible('#openUrl'), false);
  await page.fill('#itemUrl', 'exemple.com/x');
  assert.equal(await page.getAttribute('#openUrl', 'href'), 'https://exemple.com/x');
  await page.click('#cancelForm');
});

await test('connexion à la base coupée (iOS, retour d’arrière-plan) : l’enregistrement aboutit', async () => {
  const fresh = await newPage();
  await fresh.page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...a) { const r = open.apply(this, a); r.addEventListener('success', () => { window.__db = r.result; }); return r; };
  });
  await fresh.page.goto(BASE);
  await fresh.page.waitForSelector('#emptyState:not([hidden])');
  await fresh.page.evaluate(() => window.__db.close());
  await fresh.page.click('#addButton');
  await fresh.page.fill('#itemName', 'Survit');
  await fresh.page.click('#saveButton');
  await fresh.page.waitForSelector('#itemSheet', { state: 'hidden' });
  assert.equal(await dbCount(fresh.page), 1);
  await fresh.ctx.close();
});

await test('mise à jour : proposée quand elle est prête, appliquée en un toucher, fiches intactes', async () => {
  // Serveur à part, dont on change la version publiée pendant le test.
  const root = path.join(here, '..');
  let version = null;
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
    try {
      let body = fs.readFileSync(path.join(root, name));
      if (version && /service-worker\.js|app\.js/.test(name)) body = String(body).replace(/((?:APP_)?VERSION = ')[^']+/, `$1${version}`);
      res.writeHead(200, { 'content-type': types[path.extname(name)] || 'application/octet-stream' }); res.end(body);
    } catch { res.writeHead(404); res.end(); }
  }).listen(0);
  await new Promise(r => server.once('listening', r));
  const fresh = await newPage();
  try {
    const p = fresh.page;
    await p.goto(`http://localhost:${server.address().port}/`);
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    await p.click('#addButton'); await p.fill('#itemName', 'Avant mise à jour'); await p.click('#saveButton');
    await p.waitForSelector('#grid .card');
    assert.equal(await p.isVisible('#updateRow'), false);
    const before = await p.textContent('#appVersion');
    assert.equal(before, /VERSION = '([^']+)/.exec(fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8'))[1], 'app.js et service-worker.js : même version');
    version = '99.0.0';
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // retour dans l'app
    await p.waitForSelector('#updateRow:not([hidden])', { timeout: 10000 });
    await p.screenshot({ path: path.join(OUT, 'update.png') });
    await Promise.all([p.waitForEvent('load'), p.click('#updateButton')]);
    await p.waitForFunction(() => document.getElementById('appVersion').textContent === '99.0.0');
    assert.equal((await items(p))[0].title, 'Avant mise à jour');
    assert.equal(await p.isVisible('#updateRow'), false);
  } finally { await fresh.ctx.close(); server.close(); }
});

await test('app fermée par iOS pendant une saisie : fiche, captures et saisies retrouvées', async () => {
  const { ctx, page: p } = await newPage();
  await p.goto(BASE);
  await p.click('#addButton');
  await p.setInputFiles('#captureInput', [fx('film.png'), fx('book.png')]);
  await p.waitForSelector('#analysis.done');
  await p.click('#skipButton');
  await p.waitForFunction(() => document.querySelector('#analysis.done') && document.getElementById('itemName').value);
  await p.fill('#itemName', 'Mon titre'); await p.fill('#itemNotes', 'à offrir');
  await p.reload(); // même effet qu'une fermeture : la mémoire est perdue
  await p.waitForSelector('#itemSheet[open]');
  assert.equal(await p.textContent('#queueInfo'), '2 sur 2');
  await p.waitForSelector('#analysis.done', { timeout: 30000 });
  assert.equal(await p.inputValue('#itemName'), 'Mon titre'); assert.equal(await p.inputValue('#itemNotes'), 'à offrir');
  await p.click('#saveButton');
  await p.waitForSelector('#itemSheet', { state: 'hidden' });
  assert.ok((await items(p))[0].img, 'capture conservée');
  // Modification en cours, puis fiche fermée : rien ne revient ensuite.
  await p.click('.card-main'); await p.fill('#itemCreator', 'Quelqu’un');
  await p.reload(); await p.waitForSelector('#itemSheet[open]');
  assert.equal(await p.textContent('#formTitle'), 'Modifier'); assert.equal(await p.inputValue('#itemCreator'), 'Quelqu’un');
  await p.click('#cancelForm');
  await p.reload(); await p.waitForSelector('#grid .card'); await p.waitForTimeout(300);
  assert.equal(await p.isVisible('#itemSheet'), false);
  await ctx.close();
});

await test('moteur de lecture coupé en route : relancé tout seul', async () => {
  const { ctx, page: p } = await newPage({ serviceWorkers: 'block' });
  let calls = 0;
  await p.route('**/worker.min.js', r => ++calls === 1 ? r.fulfill({ contentType: 'text/javascript', body: '' }) : r.continue());
  await p.clock.install();
  await p.goto(BASE);
  await p.click('#addButton'); await p.setInputFiles('#captureInput', fx('film.png'));
  await p.waitForFunction(() => window.Tesseract);
  await p.clock.runFor(50000);
  await p.waitForSelector('#analysis.done', { timeout: 20000 });
  assert.equal(await p.inputValue('#itemName'), 'Interstellar'); assert.equal(calls, 2);
  await ctx.close();
});

await test('grande collection : affichage progressif, position gardée après une modification', async () => {
  const { ctx, page: p } = await newPage();
  await p.goto(BASE); await p.waitForSelector('#emptyState:not([hidden])');
  await p.evaluate(() => new Promise(res => { const r = indexedDB.open('etagere-personnelle'); r.onsuccess = () => { const t = r.result.transaction('items', 'readwrite'); for (let i = 1; i <= 500; i++) t.objectStore('items').put({ id: `i${i}`, type: 'film', name: `Film ${i}`, done: false, createdAt: i, updatedAt: i }); t.oncomplete = () => { r.result.close(); res(); }; }; }));
  await p.reload(); await p.waitForSelector('#grid .card');
  assert.ok(await p.locator('.card').count() < 200, 'pas tout d’un coup');
  assert.match(await p.textContent('[data-status="todo"]'), /500/);
  for (let i = 0; i < 40 && await p.locator('.card').count() < 500; i++) { await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(60); }
  assert.equal(await p.locator('.card').count(), 500, 'toutes atteignables');
  const card = p.locator('.card', { has: p.locator('.card-title', { hasText: /^Film 100$/ }) });
  await card.scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY);
  await card.locator('.card-main').click(); await p.fill('#itemName', 'Film 100 bis'); await p.click('#saveButton');
  await p.waitForSelector('#itemSheet', { state: 'hidden' });
  assert.ok(Math.abs(await p.evaluate(() => scrollY) - y) < 60, 'position conservée');
  await p.fill('#searchInput', 'film 7'); assert.equal(await p.locator('.card').count(), 60);
  await ctx.close();
});

// Tailles d'écran : pas de débordement horizontal, captures pour contrôle visuel.
const sizes = [[320, 568, 'iphone-se1'], [375, 667, 'iphone-se'], [390, 844, 'iphone-13'], [430, 932, 'iphone-pro-max'], [768, 1024, 'ipad'], [1280, 800, 'desktop']];
for (const [w, h, label] of sizes) {
  await test(`affichage ${label} ${w}×${h}`, async () => {
    await page.setViewportSize({ width: w, height: h });
    await page.click('#statusToggle [data-status="all"]');
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(w => Math.max(document.documentElement.scrollWidth, window.innerWidth) - w, w);
    assert.ok(overflow <= 0, `débordement horizontal de ${overflow}px`);
    await page.screenshot({ path: path.join(OUT, `size-${label}.png`) });
    await page.locator('.card .card-main').first().click();
    await page.waitForSelector('#itemSheet[open]');
    try {
      await page.waitForTimeout(800); // fin de l'animation d'ouverture
      const sheet = await page.locator('#itemSheet').boundingBox();
      await page.screenshot({ path: path.join(OUT, `size-${label}-form.png`) });
      assert.ok(sheet.y >= -1 && sheet.width <= w + 1 && sheet.y + sheet.height <= h + 1, 'la fiche tient dans l’écran ' + JSON.stringify(sheet));
      const save = await page.locator('#saveButton').boundingBox();
      assert.ok(save.y + save.height <= h + 1 && save.height >= 44, 'bouton Enregistrer visible et assez grand');
    } finally { await page.click('#cancelForm'); }
  });
}

await test('aucune erreur JavaScript ni violation CSP', async () => {
  const relevant = problems.filter(p => !/favicon|net::ERR_INTERNET_DISCONNECTED|Estimating resolution|Detected \d+ diacritics/.test(p));
  assert.deepEqual(relevant, []);
});

await browser.close();
const failed = results.filter(r => !r[0]);
console.log(`\n${results.length - failed.length}/${results.length} tests réussis`);
process.exit(failed.length ? 1 : 0);
