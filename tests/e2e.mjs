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

// Tests indépendants (leur propre navigation privée) : menés en parallèle du parcours principal, deux à la fois.
const aside = [];
const lane = async () => { for (let t; (t = aside.shift());) await test(...t); };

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

// --- Outils --------------------------------------------------------------------
const rows = (page, db = 'etagere-personnelle', store = 'items') => page.evaluate(([db, store]) => new Promise((res, rej) => {
  const r = indexedDB.open(db);
  r.onsuccess = () => { const q = r.result.transaction(store).objectStore(store).getAll(); q.onsuccess = () => { r.result.close(); res(q.result.map(i => ({ ...i, data: undefined, bytes: i.data?.byteLength, image: i.image && { bytes: i.image.data?.byteLength } }))); }; q.onerror = () => rej(q.error); };
}), [db, store]);
const live = async page => (await rows(page)).filter(i => !i.deletedAt);
const titles = page => page.$$eval('#grid .card-title', els => els.map(e => e.textContent));
const go = (page, tab) => page.click(`.tab[data-value="${tab}"]`);
const closed = (page, id) => page.waitForSelector(id, { state: 'hidden' });
const card = (page, text) => page.locator('#grid [data-id]', { hasText: text });
const closeTop = async page => { const id = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight - 30).closest('dialog').id); await page.click(`#${id} [data-act="closeSheet"]`); await closed(page, `#${id}`); };
const open = async (page, text) => { await card(page, text).locator('.card-main').click(); await page.waitForSelector('#detailSheet[open]'); };
const version_ = async page => { if (await page.locator('.tab[aria-current]').getAttribute('data-value') !== 'home') await go(page, 'home'); await page.click('[data-act="openSettings"]'); const v = (await page.textContent('.version')).replace('Étagère ', ''); await closeTop(page); return v; };
async function add(page, { type, name, ...fields }) {
  await page.click('.tab-add');
  if (type) await page.click(`#typeSwitch [data-type="${type}"]`);
  await page.fill('#itemName', name);
  for (const [k, v] of Object.entries(fields)) await page.fill(`#item${k}`, v);
  await page.click('#saveButton');
  await closed(page, '#formSheet');
}
const start = async (opts, url = BASE) => { const f = await newPage(opts); await f.page.goto(url); await f.page.waitForSelector('.tab'); return f; };
const importFiles = async (page, files) => { await page.click('.tab-add'); await page.setInputFiles('#captureInput', files.map(fx)); };
// Remplit la base avant l'ouverture de l'app, dans la structure voulue.
const plant = (page, version, records) => page.evaluate(async ([version, records]) => {
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  for (const r of records) { if (r.image) r.image = { ...r.image, data: bytes(r.image.data).buffer }; if (r.imageBlob) r.imageBlob = new Blob([bytes(r.imageBlob)], { type: 'image/png' }); }
  await new Promise((res, rej) => {
    const r = indexedDB.open('etagere-personnelle', version);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onsuccess = () => { const tx = r.result.transaction('items', 'readwrite'); records.forEach(i => tx.objectStore('items').put(i)); tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = rej; };
  });
}, [version, records]);
const b64 = f => fs.readFileSync(fx(f)).toString('base64');

aside.push(['mise à jour depuis la version 2.3 : fiches et images intactes, copie de sécurité faite avant', async () => {
  const { ctx, page: p } = await newPage(); await p.goto(BASE + 'manifest.webmanifest');
  const img = b64('film.png'), size = Buffer.from(img, 'base64').length;
  await plant(p, 1, [
    { id: 'a', type: 'film', category: 'film', name: 'Ancien film', creator: 'X', url: 'https://a.fr/', notes: 'à garder', done: true, image: { data: img, type: 'image/png', w: 10, h: 10 }, createdAt: 1000, updatedAt: 2000 },
    { id: 'b', type: 'book', category: 'philosophie', name: 'Ancien livre', creator: '', url: '', notes: '', done: false, image: null, createdAt: 1100, updatedAt: 1100 },
    { id: 'c', type: 'wishlist', category: 'wishlist', name: 'Ancien article', price: '10,00 €', url: 'https://b.fr/x', notes: '', done: false, image: { data: img, type: 'image/png' }, createdAt: 1200, updatedAt: 1200 },
    { id: 'p', type: 'film', category: 'film', name: 'Du prototype', done: false, imageBlob: b64('book.png'), createdAt: 1, updatedAt: 1 }]);
  await p.goto(BASE); await p.waitForSelector('.home-section');
  const all = await live(p), images = await rows(p, undefined, 'images'); assert.equal(all.length, 4);
  const a = all.find(i => i.id === 'a'); assert.deepEqual([a.name, a.notes, a.url, a.done, a.createdAt, a.updatedAt], ['Ancien film', 'à garder', 'https://a.fr/', true, 1000, 2000]);
  assert.equal(images.find(i => i.id === 'a').bytes, size, 'image à l’octet près'); assert.equal(images.length, 3, 'image du prototype convertie');
  const copy = await rows(p, 'etagere-securite'); assert.equal(copy.length, 4); assert.equal(copy.find(i => i.id === 'a').image.bytes, size);
  await p.click('[data-act="openSettings"]'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="exportCopy"]')]);
  assert.equal(JSON.parse(fs.readFileSync(await dl.path(), 'utf8')).items.filter(i => i.item.image).length, 3); await ctx.close();
}]);

aside.push(['copie de sécurité impossible : rien n’est modifié, export proposé, reprise ensuite', async () => {
  const { ctx, page: p } = await newPage(); await p.goto(BASE + 'manifest.webmanifest');
  await plant(p, 1, [{ id: 'a', type: 'film', category: 'film', name: 'Précieux', done: false, image: { data: b64('blank.jpg'), type: 'image/jpeg' }, createdAt: 1, updatedAt: 1 }]);
  await p.addInitScript(() => { if (sessionStorage.ok) return; const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, v) { if (n === 'etagere-securite') throw new DOMException('plein', 'QuotaExceededError'); return o.apply(this, v ? [n, v] : [n]); }; });
  await p.goto(BASE); await p.waitForSelector('[data-act="exportRaw"]');
  assert.match(await p.textContent('#screen'), /Tes fiches sont intactes/); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="exportRaw"]')]);
  assert.ok(JSON.parse(fs.readFileSync(await dl.path(), 'utf8')).items[0].item.image); assert.ok((await rows(p))[0].image.bytes, 'base inchangée');
  await p.evaluate(() => { sessionStorage.ok = 1; }); await p.click('[data-act="reload"]'); await p.waitForSelector('.home-section, .shelf, .quiet-btn[data-act="customizeHome"]');
  assert.ok((await live(p))[0].img); await ctx.close();
}]);

aside.push(['hors ligne : l’app et la lecture des captures fonctionnent sans réseau', async () => {
  const { ctx, page: p } = await start(); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload();
  const cached = () => p.evaluate(async () => (await (await caches.open('etagere-vendor-tesseract-7.0.0')).keys()).length);
  for (let i = 0; i < 60 && await cached() < 5; i++) await p.waitForTimeout(500);
  assert.equal(await cached(), 5); await ctx.setOffline(true); await p.reload(); await p.waitForSelector('.tab');
  await importFiles(p, ['manga.png']); await p.waitForSelector('#analysis.done', { timeout: 60000 }); assert.equal(await p.inputValue('#itemName'), 'One Piece'); await ctx.close();
}]);

aside.push(['connexion à la base coupée (iOS, retour d’arrière-plan) : l’enregistrement aboutit', async () => {
  const { ctx, page: p } = await newPage();
  await p.addInitScript(() => { const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { const r = open.apply(this, a); r.addEventListener('success', () => { if (a[0] === 'etagere-personnelle') window.__db = r.result; }); return r; }; });
  await p.goto(BASE); await p.waitForSelector('.tab'); await p.evaluate(() => window.__db.close()); await add(p, { name: 'Survit' }); assert.equal((await live(p)).length, 1); await ctx.close();
}]);

aside.push(['mise à jour : proposée quand elle est prête, appliquée en un toucher, fiches intactes', async () => {
  // Serveur à part, dont on change la version publiée pendant le test.
  const root = path.join(here, '..');
  let version = null;
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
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
    await add(p, { name: 'Avant mise à jour' });
    assert.equal(await p.isVisible('#updateRow'), false);
    const before = await version_(p);
    assert.equal(before, /VERSION = '([^']+)/.exec(fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8'))[1], 'app.js et service-worker.js : même version');
    version = '99.0.0';
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // retour dans l'app
    await p.waitForSelector('#updateRow:not([hidden])', { timeout: 10000 });
    await p.screenshot({ path: path.join(OUT, 'update.png') });
    await Promise.all([p.waitForEvent('load'), p.click('#updateButton')]);
    await p.waitForSelector('.tab');
    assert.equal(await version_(p), '99.0.0');
    assert.equal((await rows(p))[0].name, 'Avant mise à jour');
    assert.equal(await p.isVisible('#updateRow'), false);
  } finally { await fresh.ctx.close(); server.close(); }
}]);


aside.push(['app fermée par iOS pendant une saisie : captures et saisies retrouvées', async () => {
  const { ctx, page: p } = await start(); await importFiles(p, ['film.png', 'book.png']);
  await p.waitForFunction(() => document.querySelectorAll('.queue-row').length === 2 && !document.querySelector('.queue-row .spinner'), null, { timeout: 60000 });
  await p.click('.queue-row >> nth=0'); await p.click('#skipButton'); await p.waitForFunction(() => document.querySelectorAll('.queue-row').length === 1);
  await p.click('.queue-row'); await p.fill('#itemName', 'Mon titre'); await p.fill('#itemNotes', 'à offrir');
  await p.reload(); await p.waitForSelector('#formSheet[open]'); await p.waitForSelector('#analysis.done', { timeout: 30000 });
  assert.equal(await p.inputValue('#itemName'), 'Mon titre'); assert.equal(await p.inputValue('#itemNotes'), 'à offrir');
  await p.click('#saveButton'); await closed(p, '#formSheet'); await closed(p, '#queueSheet'); assert.ok((await live(p))[0].img, 'capture conservée');
  await go(p, 'watchlist'); await open(p, 'Mon titre'); await p.click('[data-act="editItem"]'); await p.fill('#itemCreator', 'Quelqu’un');
  await p.reload(); await p.waitForSelector('#formSheet[open]'); assert.equal(await p.textContent('#formTitle'), 'Modifier'); assert.equal(await p.inputValue('#itemCreator'), 'Quelqu’un');
  await p.click('#cancelForm'); await p.reload(); await p.waitForSelector('#grid .card'); await p.waitForTimeout(300); assert.equal(await p.isVisible('#formSheet'), false); await ctx.close();
}]);

aside.push(['moteur de lecture coupé en route : relancé tout seul', async () => {
  const { ctx, page: p } = await newPage({ serviceWorkers: 'block' }); let calls = 0;
  await p.route('**/worker.min.js', r => ++calls === 1 ? r.fulfill({ contentType: 'text/javascript', body: '' }) : r.continue());
  await p.clock.install(); await p.goto(BASE); await p.waitForSelector('.tab'); await importFiles(p, ['film.png']); await p.waitForFunction(() => window.Tesseract); await p.clock.runFor(50000);
  await p.waitForSelector('#analysis.done', { timeout: 20000 }); assert.equal(await p.inputValue('#itemName'), 'Interstellar'); assert.equal(calls, 2); await ctx.close();
}]);

aside.push(['5 000 fiches : ouverture, recherche et position rapides et stables', async () => {
  const { ctx, page: p } = await start();
  await p.evaluate(async () => { const { putAll } = await import('./js/db.js'); const l = []; for (let i = 1; i <= 5000; i++) l.push({ item: { id: `i${i}`, type: 'film', category: 'film', name: `Film ${i}`, done: false, createdAt: i, updatedAt: i }, image: null }); await putAll(l); });
  const t0 = Date.now(); await p.reload(); await p.waitForSelector('.home-section'); const opened = Date.now() - t0;
  await go(p, 'watchlist'); assert.ok(await p.locator('.card').count() < 200, 'pas tout d’un coup'); assert.match(await p.textContent('#statusTabs [data-value="todo"]'), /5.000/);
  for (let i = 0; i < 12; i++) { await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(60); }
  const c = p.locator('.card', { has: p.locator('.card-title', { hasText: /^Film 4800$/ }) }); await c.scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY); assert.ok(y > 3000);
  await c.locator('.card-main').click(); await p.click('[data-act="editItem"]'); await p.fill('#itemName', 'Film 4800 bis'); await p.click('#saveButton'); await closed(p, '#formSheet'); await closeTop(p); await closed(p, '#detailSheet');
  assert.ok(Math.abs(await p.evaluate(() => scrollY) - y) < 60, 'position conservée');
  await go(p, 'search'); const ms = await p.evaluate(() => { const i = document.getElementById('searchInput'), t = performance.now(); i.value = 'film 77'; i.dispatchEvent(new Event('input', { bubbles: true })); return performance.now() - t; });
  assert.ok(opened < 5000 && ms < 600, `ouverture ${opened} ms, recherche ${Math.round(ms)} ms`); await ctx.close();
}]);

const lanes = [lane(), lane()];

// Aucun catalogue n'est contacté pour de vrai ; toute adresse extérieure est notée.
const outside = [];
const { ctx, page } = await newPage({ serviceWorkers: 'block' });
await ctx.route(url => url.origin !== new URL(BASE).origin && url.protocol.startsWith('http'), route => {
  const url = route.request().url(); outside.push(route.request().method() + ' ' + url + (route.request().postData() || ''));
  const headers = { 'access-control-allow-origin': '*' };
  if (url.includes('api.tvmaze.com')) return route.fulfill({ headers, json: [{ show: { name: 'Stranger Things', premiered: '2016-07-15', genres: ['Drama', 'Science-Fiction'], webChannel: { name: 'Netflix' }, image: { medium: 'https://static.tvmaze.com/m.jpg', original: 'https://static.tvmaze.com/o.jpg' } } }] });
  if (url.includes('static.tvmaze.com')) return route.fulfill({ headers, contentType: 'image/png', body: fs.readFileSync(fx('series.png')) });
  if (url.includes('openlibrary.org/search')) return route.fulfill({ headers, json: { docs: [] } });
  return route.fulfill({ status: 503, headers, body: '' });
});
await page.goto(BASE);
await page.waitForSelector('.tab');

await test('premier lancement, ajout d’un film, données conservées après rechargement', async () => {
  assert.match(await page.textContent('#screen'), /Ton étagère est prête/);
  await go(page, 'watchlist');
  await add(page, { name: 'Dune : deuxième partie', Creator: 'Denis Villeneuve' });
  assert.deepEqual(await titles(page), ['Dune : deuxième partie']);
  await page.reload(); await page.waitForSelector('#grid .card');
  assert.deepEqual(await titles(page), ['Dune : deuxième partie']);
});

await test('titre obligatoire, lien invalide refusé, lien incomplet corrigé', async () => {
  await page.click('.tab-add');
  await page.click('#saveButton'); assert.match(await page.textContent('#formError'), /titre/);
  await page.fill('#itemName', 'Test lien'); await page.fill('#itemUrl', 'pas un lien');
  await page.click('#saveButton'); assert.match(await page.textContent('#formError'), /lien/i);
  await page.fill('#itemUrl', 'www.allocine.fr/film/123'); await page.click('#saveButton'); await closed(page, '#formSheet');
  assert.equal((await live(page)).find(i => i.name === 'Test lien').url, 'https://www.allocine.fr/film/123');
});

await test('doublon signalé, même écrit autrement', async () => {
  await page.click('.tab-add'); await page.fill('#itemName', 'dune, DEUXIEME partie'); await page.click('#saveButton');
  assert.match(await page.textContent('#formError'), /déjà dans ta watchlist/);
  await page.click('#cancelForm'); assert.equal((await live(page)).length, 2);
});

await test('cocher « terminé » : annulable d’un second toucher, puis change de liste, date notée', async () => {
  const check = card(page, 'Dune').locator('.check-btn'), gone = () => page.waitForFunction(() => ![...document.querySelectorAll('#grid .card-title')].some(t => t.textContent.includes('Dune')));
  await check.click(); await page.waitForSelector('.card.done');
  assert.match(await page.textContent('#statusTabs [data-value="done"]'), /1/);
  await check.click(); await page.waitForFunction(() => !document.querySelector('.card.done')); await page.waitForTimeout(1700);
  assert.ok((await titles(page)).includes('Dune : deuxième partie'));
  assert.deepEqual((await live(page)).find(i => /Dune/.test(i.name)).history, [], 'hésitation sans trace');
  await check.click(); await gone();
  await page.click('#statusTabs [data-value="done"]');
  assert.match(await card(page, 'Dune').textContent(), /Terminé le/);
  assert.equal(await page.isVisible('#toast.show'), false, 'aucun message superflu');
  await page.click('#statusTabs [data-value="todo"]');
});

await test('fiche : statut, progression, note, notes personnelles et collection enregistrés aussitôt', async () => {
  await add(page, { type: 'series', name: 'Severance' });
  await open(page, 'Severance');
  await page.click('[data-act="detailStatus"][data-value="doing"]');
  for (const [k, v] of [['season', '2'], ['episode', '3'], ['episodes', '10']]) { await page.fill(`[data-progress="${k}"]`, v); await page.locator(`[data-progress="${k}"]`).blur(); await page.waitForFunction(([k, v]) => document.querySelector(`[data-progress="${k}"]`)?.value === v, [k, v]); }
  await page.waitForSelector('.progress .bar');
  await page.fill('[data-detail="notes"]', 'Voir avec Léa');
  await page.click('[data-act="newCollection"]'); await page.fill('#collectionName', 'Hiver'); await page.click('#collectionForm button');
  await page.waitForSelector('[data-act="toggleCollection"][aria-pressed="true"]');
  await page.click('[data-act="detailStatus"][data-value="done"]'); await page.click('[data-act="rate"][data-value="4"]'); await page.waitForSelector('.rating .on >> nth=3');
  await page.click('[data-act="detailStatus"][data-value="doing"]'); await page.waitForSelector('.progress');
  await closeTop(page);
  const s = (await live(page)).find(i => i.name === 'Severance');
  assert.deepEqual([s.status, s.rating, s.notes, s.collections, s.progress], ['doing', 4, 'Voir avec Léa', ['Hiver'], { season: 2, episode: 3, episodes: 10 }]);
});

await test('modifier : type et genre personnel, puis filtre par genre', async () => {
  await open(page, 'Test lien'); await page.click('[data-act="editItem"]');
  assert.equal(await page.inputValue('#itemUrl'), 'https://www.allocine.fr/film/123');
  await page.click('#typeSwitch [data-type="book"]'); await page.click('#categoryChips [data-new]');
  await page.fill('#newCategory', 'Cuisine'); await page.click('#addCategory');
  await page.fill('#itemName', 'L’Éthique'); await page.fill('#itemCreator', 'Spinoza'); await page.click('#saveButton'); await closed(page, '#formSheet');
  assert.match(await page.textContent('#detailSheet .byline'), /Livre, cuisine/); await closeTop(page);
  await page.click('[data-act="openFilters"]'); await page.click('[data-act="pickFilter"][data-value="Cuisine"]'); await closeTop(page);
  assert.deepEqual(await titles(page), ['L’Éthique']);
  await page.click('[data-act="dropFilter"]');
});

await test('accueil : en cours, épisode suivant en un toucher, sections réglables', async () => {
  await go(page, 'home');
  assert.match(await page.textContent('.doing-row'), /Saison 2, épisode 3 sur 10/);
  await page.click('[data-act="nextStep"]'); await page.waitForFunction(() => /épisode 4/.test(document.querySelector('.doing-row').textContent));
  await page.click('[data-act="customizeHome"]'); await page.uncheck('[data-home="collections"]');
  await page.click('[data-act="moveSection"][data-value="year"][data-by="-1"]'); await closeTop(page);
  assert.equal(await page.isVisible('.collections'), false);
  await page.reload(); await page.waitForSelector('.home-section'); assert.equal(await page.isVisible('.collections'), false, 'réglage conservé');
  await page.evaluate(() => { const p = JSON.parse(localStorage['etagere.prefs']); delete p.home; localStorage['etagere.prefs'] = JSON.stringify(p); });
  await page.reload(); await page.waitForSelector('.collections');
});

await test('import d’une capture : lecture locale, cadrage, recadrage, enregistrement', async () => {
  await go(page, 'watchlist'); await importFiles(page, ['film.png']);
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'Interstellar'); assert.equal(await page.inputValue('#itemCreator'), 'Christopher Nolan');
  assert.equal(await page.getAttribute('#typeSwitch [data-type="film"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('#categoryChips [data-cat="Science-fiction"]', 'aria-checked'), 'true');
  const auto = await page.$eval('#cropBox', b => [b.style.left, b.style.top, b.style.width, b.style.height].map(parseFloat));
  [0, 6.3, 100, 56.3].forEach((v, i) => assert.ok(Math.abs(auto[i] - v) < 2, 'cadrage proposé ' + auto));
  assert.equal(await page.isVisible('#titleChips'), true); assert.equal(await page.$eval('#formScroll', e => e.scrollWidth - e.clientWidth), 0, 'rien ne dépasse à droite');
  await page.click('#cropButton'); await page.waitForTimeout(100);
  const drag = async (sel, x, y) => { const st = await page.locator('#mediaStage').boundingBox(), h = await page.locator(sel).boundingBox(); await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await page.mouse.down(); await page.mouse.move(st.x + st.width * x, st.y + st.height * y, { steps: 6 }); await page.mouse.up(); };
  await drag('.handle.se', .95, .62); await drag('.handle.nw', .05, .07);
  await page.click('#cropButton'); await page.screenshot({ path: path.join(OUT, 'import-film.png') });
  await page.click('#saveButton'); await closed(page, '#formSheet');
  const it = (await live(page)).find(i => i.name === 'Interstellar'), img = (await rows(page, undefined, 'images')).find(i => i.id === it.id);
  assert.ok(it.img && img.bytes > 5000 && img.bytes < 400000, `image compressée (${img?.bytes})`);
  await page.waitForFunction(() => [...document.querySelectorAll('#grid .cover img')].some(i => i.naturalWidth > 0));
});

await test('import de plusieurs captures : seules les incertaines demandent une vérification', async () => {
  const before = (await live(page)).length;
  await importFiles(page, ['manga.png', 'blank.jpg', 'film.png']);
  await page.waitForSelector('#queueSheet[open]');
  await page.waitForFunction(() => document.querySelectorAll('.queue-row').length === 3 && !document.querySelector('.queue-row .spinner'), null, { timeout: 60000 });
  const labels = await page.$$eval('.queue-row .verdict', v => v.map(x => x.textContent));
  assert.deepEqual(labels, ['Prêt', 'Titre à saisir', 'Déjà dans ta collection']);
  await page.screenshot({ path: path.join(OUT, 'import-queue.png') });
  await page.click('[data-act="saveReady"]'); await page.waitForFunction(() => document.querySelectorAll('.queue-row').length === 2);
  await page.click('.queue-row >> nth=0'); await page.waitForSelector('#formSheet[open]');
  assert.equal(await page.inputValue('#itemName'), ''); assert.match(await page.textContent('#analysisStatusText'), /Aucun texte lisible/);
  await page.click('#skipButton'); await page.waitForFunction(() => document.querySelectorAll('.queue-row').length === 1);
  await page.click('.queue-row'); await page.click('#skipButton'); await closed(page, '#queueSheet');
  const after = await live(page); assert.equal(after.length, before + 1);
  const manga = after.find(i => i.name === 'One Piece'); assert.equal(manga.category, 'manga'); assert.ok(manga.img);
});

await test('wishlist : prix lu, lien jamais inventé, lien collé, ouverture directe', async () => {
  await go(page, 'wishlist'); await importFiles(page, ['product.png']);
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.match(await page.inputValue('#itemName'), /^Sony WH-1000XM5/); assert.equal(await page.inputValue('#itemPrice'), '349,99 €');
  assert.equal(await page.inputValue('#itemUrl'), '', 'aucun lien inventé'); assert.match(await page.textContent('#urlHint'), /amazon\.fr/);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  await page.evaluate(() => navigator.clipboard.writeText('Regarde : https://www.amazon.fr/dp/B09XS7JWHH?ref=abc'));
  await page.click('[data-paste="itemUrl"]'); await page.waitForFunction(() => document.getElementById('itemUrl').value !== '');
  await page.click('#saveButton'); await closed(page, '#formSheet');
  assert.equal(await page.getAttribute('.shop-link', 'href'), 'https://www.amazon.fr/dp/B09XS7JWHH?ref=abc');
  assert.match(await page.textContent('#summary'), /349,99/);
});

await test('prix suivi à la main, priorité, comparaison de deux articles', async () => {
  await open(page, 'Sony'); await page.fill('#newPrice', '299,5'); await page.click('#priceForm button');
  await page.waitForFunction(() => /299,50/.test(document.querySelector('.price-line strong').textContent));
  await page.click('[data-act="detailPriority"][data-value="2"]'); await page.waitForSelector('.stand .ribbon'); await closeTop(page);
  await add(page, { name: 'Bose QuietComfort', Price: '250', Specs: 'Autonomie : 24 h' });
  assert.match(await page.textContent('#summary'), /549,50/);
  const box = await card(page, 'Bose').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.waitForSelector('#menuSheet[open]'); await page.mouse.up(); await page.waitForTimeout(400);
  await page.click('.menu-item:has-text("Comparer")'); await card(page, 'Sony').locator('.card-main').click(); await page.click('[data-act="comparePicked"]');
  assert.match(await page.textContent('.compare .best'), /250,00/); assert.match(await page.textContent('.compare'), /24 h/); assert.match(await page.textContent('.compare'), /Non renseigné/);
  await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, 'compare.png') }); await closeTop(page);
  assert.equal(await page.isVisible('#selectBar'), false);
});

await test('recherche dans toute la collection, sans accents ni casse, par collection', async () => {
  await go(page, 'search'); const find = async q => { await page.fill('#searchInput', q); return titles(page); };
  assert.deepEqual(await find('ETHIQUE spinoza'), ['L’Éthique']); assert.deepEqual(await find('lea'), ['Severance'], 'dans les notes');
  assert.equal((await find('casque')).length, 1, 'articles compris');
  await find('xyzxyz'); assert.match(await page.textContent('#emptyState'), /Aucun résultat/);
  await page.click('[data-act="clearSearch"]'); await page.click('[data-act="searchCollection"]'); assert.deepEqual(await titles(page), ['Severance']); await page.click('[data-act="searchCollection"]');
});

await test('gestes : glisser à droite termine, à gauche supprime, annulation possible', async () => {
  const swipe = async (text, dx) => { const b = await card(page, text).boundingBox(); await page.mouse.move(b.x + 150, b.y + 30); await page.mouse.down(); await page.mouse.move(b.x + 150 + dx, b.y + 32, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(450); };
  await swipe('One Piece', 40); assert.equal((await live(page)).find(i => i.name === 'One Piece').status, 'todo', 'petit glissement sans effet');
  assert.equal(await page.isVisible('#detailSheet'), false);
  await swipe('One Piece', 110); await page.waitForSelector('.row.done:has-text("One Piece")'); assert.equal((await live(page)).find(i => i.name === 'One Piece').status, 'done');
  const n = (await live(page)).length;
  await swipe('One Piece', -110); await page.waitForSelector('#toast.show'); assert.equal((await live(page)).length, n - 1);
  await page.click('#toastAction'); await card(page, 'One Piece').waitFor(); assert.equal((await live(page)).length, n);
});

await test('liste ou grille, tri de A à Z', async () => {
  await go(page, 'watchlist'); await page.click('#statusTabs [data-value="all"]'); await page.click('[data-act="toggleView"]'); await page.waitForSelector('#grid.rows .row');
  await page.click('[data-act="openFilters"]'); await page.click('[data-act="pickFilter"][data-value="az"]'); await closeTop(page);
  const t = await titles(page); assert.ok(t.length > 3); assert.deepEqual(t, [...t].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })));
  await page.click('[data-act="toggleView"]');
});

await test('journal : dates retrouvées dans le calendrier', async () => {
  await go(page, 'home'); await page.click('.appbar [data-act="openJournal"]');
  assert.match(await page.textContent('.entries'), /Dune/); await page.click('.day:not(:disabled) >> nth=0'); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'journal.png') }); await page.click('.entry >> nth=0'); await page.waitForSelector('#detailSheet[open]');
  // Un message va dans la feuille affichée au-dessus, pas dans celle qu'elle recouvre.
  await page.evaluate(async () => (await import('./js/ui.js')).notify('essai')); assert.equal(await page.textContent('#detailSheet [role="alert"]'), 'essai'); await closeTop(page); await closeTop(page);
});

let backupPath;
await test('sauvegarde complète avec images, puis export d’une seule collection', async () => {
  const total = (await live(page)).length;
  await page.click('[data-act="openSettings"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="exportData"]')]);
  backupPath = path.join(OUT, dl.suggestedFilename()); await dl.saveAs(backupPath);
  const data = JSON.parse(fs.readFileSync(backupPath, 'utf8')); assert.equal(data.version, 3); assert.equal(data.items.length, total);
  assert.ok(data.items.filter(i => i.item.image?.data.startsWith('data:image/')).length >= 3);
  await page.waitForFunction(() => /Tout est sauvegardé/.test(document.getElementById('backupStatus').textContent));
  await page.selectOption('#exportScope', 'collection:Hiver');
  const [part] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="exportData"]')]);
  assert.equal(JSON.parse(fs.readFileSync(await part.path(), 'utf8')).items.length, 1); assert.match(part.suggestedFilename(), /hiver/i);
  await closeTop(page);
});

await test('restauration sur un appareil vierge, répétée sans doublon ; fichier abîmé refusé', async () => {
  const { ctx, page: p } = await start(); const n = (await live(page)).length;
  await p.click('[data-act="openSettings"]'); const msg = re => p.waitForFunction(r => new RegExp(r).test(document.querySelector('.sheet-message').textContent), re);
  await p.setInputFiles('#restoreInput', backupPath); await msg(`${n} fiches ajoutées`); assert.equal((await live(p)).length, n);
  await p.setInputFiles('#restoreInput', backupPath); await msg('Tout était déjà là');
  await p.setInputFiles('#restoreInput', { name: 'x.json', mimeType: 'application/json', buffer: fs.readFileSync(backupPath).subarray(0, 900) }); await msg('incomplet'); assert.equal((await live(p)).length, n);
  await closeTop(p); await go(p, 'watchlist'); await p.click('#statusTabs [data-value="all"]'); await p.waitForFunction(() => [...document.querySelectorAll('#grid .cover img')].filter(i => i.naturalWidth).length >= 2);
  await ctx.close();
});

await test('corbeille : remettre une fiche, vider définitivement', async () => {
  await go(page, 'watchlist'); await open(page, 'L’Éthique'); await page.click('[data-act="deleteItem"]'); await closed(page, '#detailSheet');
  await go(page, 'home'); await page.click('[data-act="openSettings"]'); await page.click('[data-act="restoreItem"]'); await page.waitForFunction(() => !document.querySelector('[data-act="restoreItem"]'));
  assert.ok((await live(page)).some(i => i.name === 'L’Éthique')); await closeTop(page);
  await go(page, 'watchlist'); await open(page, 'L’Éthique'); await page.click('[data-act="deleteItem"]'); await closed(page, '#detailSheet');
  await go(page, 'home'); await page.click('[data-act="openSettings"]'); await page.click('[data-act="emptyTrash"]'); assert.ok((await rows(page)).some(i => i.name === 'L’Éthique'), 'une confirmation est demandée');
  await page.click('[data-act="emptyTrash"]'); await page.waitForFunction(() => !document.querySelector('[data-act="emptyTrash"]')); assert.ok(!(await rows(page)).some(i => i.name === 'L’Éthique')); await closeTop(page);
});

await test('genres et collections : renommer, puis retirer, sans perdre de fiche', async () => {
  await page.click('[data-act="openSettings"]'); await page.click('[data-act="renameLabel"]'); await page.fill('.order-row form input', 'Décembre'); await page.click('.order-row form button');
  await page.waitForSelector('.order-row:has-text("Décembre")'); assert.deepEqual((await live(page)).find(i => i.name === 'Severance').collections, ['Décembre']);
  await page.click('[data-act="removeLabel"]'); await page.waitForFunction(() => !document.querySelector('[data-act="removeLabel"]')); assert.deepEqual((await live(page)).find(i => i.name === 'Severance').collections, []); await closeTop(page);
});

await test('apparence : automatique, claire, sombre, conservée à la réouverture', async () => {
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'dark' }); assert.equal(await bg(), 'rgb(20, 27, 24)');
  await page.click('[data-act="openSettings"]'); await page.click('[data-act="setTheme"][data-value="light"]'); assert.equal(await bg(), 'rgb(244, 245, 243)');
  await page.reload(); await page.waitForSelector('.tab'); assert.equal(await bg(), 'rgb(244, 245, 243)');
  await page.emulateMedia({ colorScheme: 'light' });
});

await test('confidentialité : rien n’est envoyé avant l’accord, puis seulement le titre', async () => {
  assert.deepEqual(outside, [], 'aucune connexion extérieure pendant tout ce qui précède');
  await go(page, 'watchlist'); await page.click('.tab-add'); await page.click('#typeSwitch [data-type="series"]');
  await page.fill('#itemName', 'Stranger Things'); await page.fill('#itemNotes', 'note secrète'); await page.click('#findCover'); await page.waitForSelector('[data-act="allowOnline"]');
  assert.deepEqual(outside, []); await page.screenshot({ path: path.join(OUT, 'online-ask.png') });
  await page.click('[data-act="allowOnline"]'); await page.click('[data-act="useCover"]'); await closed(page, '#coverSheet'); await page.waitForSelector('#mediaStage:not([hidden])');
  await page.click('#saveButton'); await closed(page, '#formSheet');
  const s = (await live(page)).find(i => i.name === 'Stranger Things'); assert.ok(s.img); assert.equal(s.category, 'Science-fiction');
  assert.deepEqual([...new Set(outside)], ['GET https://api.tvmaze.com/search/shows?q=Stranger%20Things', 'GET https://static.tvmaze.com/m.jpg', 'GET https://static.tvmaze.com/o.jpg']);
});

await test('catalogue activé : titre mal lu corrigé, affiche officielle ; en panne, l’import continue', async () => {
  await open(page, 'Stranger Things'); await page.click('[data-act="deleteItem"]'); await closed(page, '#detailSheet');
  await importFiles(page, ['series.png', 'film.png']);
  await page.waitForFunction(() => document.querySelectorAll('.queue-row').length === 2 && !document.querySelector('.queue-row .spinner'), null, { timeout: 60000 });
  assert.match(await page.textContent('.queue-row >> nth=0'), /Stranger Things.*Identifié sur TVmaze/s); assert.match(await page.textContent('.queue-row >> nth=1'), /Interstellar/);
  await page.click('[data-act="dropQueue"]'); await page.click('[data-act="dropQueue"]'); await closed(page, '#queueSheet');
  await go(page, 'home'); await page.click('[data-act="openSettings"]'); await page.uncheck('#onlineSwitch'); await closeTop(page);
});

await test('saisie conservée quand on ajoute une capture, mauvais fichier refusé', async () => {
  await go(page, 'watchlist'); await page.click('.tab-add'); await page.fill('#itemNotes', 'conseillé par Léa');
  await page.setInputFiles('#captureInput', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }); assert.match(await page.textContent('#formError'), /fichiers image/);
  await page.setInputFiles('#captureInput', [fx('blank.jpg')]); await page.waitForSelector('#skipButton:not([hidden])'); assert.equal(await page.inputValue('#itemNotes'), 'conseillé par Léa');
  await page.click('#cancelForm'); await closed(page, '#formSheet');
});

await test('affiches chargées à l’arrêt du défilement, mémoire libérée plus loin', async () => {
  await page.evaluate(async () => { const { putAll, getImage, getAllItems } = await import('./js/db.js'); const src = (await getAllItems()).find(i => i.name === 'Interstellar'), image = await getImage(src.id), l = []; for (let i = 0; i < 240; i++) l.push({ item: { ...src, id: `x${i}`, name: `Affiche ${i}`, createdAt: i + 1 }, image }); await putAll(l); });
  await page.reload(); await page.waitForSelector('.tab'); await go(page, 'watchlist'); await page.click('#statusTabs [data-value="all"]');
  for (let i = 0; i < 12; i++) { await page.evaluate(() => scrollTo(0, 1e7)); await page.waitForTimeout(80); }
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight / 2));
  await page.waitForFunction(() => { const v = [...document.querySelectorAll('.card img')].filter(i => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }); return v.length > 2 && v.every(i => i.naturalWidth); }, null, { timeout: 4000 });
  assert.ok(await page.locator('.card').count() > 200); assert.ok(await page.locator('.card img[src]').count() < 60);
  await page.evaluate(async () => (await import('./js/db.js')).removeAll(Array.from({ length: 240 }, (_, i) => `x${i}`))); await page.reload(); await page.waitForSelector('.tab');
});

// Tailles d'écran : rien ne dépasse, les boutons restent accessibles, dans les deux apparences.
for (const [w, h, label] of [[320, 568, 'iphone-se1'], [375, 667, 'iphone-se'], [390, 844, 'iphone-13'], [430, 932, 'iphone-pro-max'], [768, 1024, 'ipad'], [1280, 800, 'desktop']]) {
  await test(`affichage ${label} ${w}×${h}`, async () => {
    await page.setViewportSize({ width: w, height: h });
    const fits = async where => { const over = await page.evaluate(w => Math.max(document.documentElement.scrollWidth, innerWidth) - w, w); assert.ok(over <= 0, `${where} : débordement de ${over}px`); };
    for (const tab of ['home', 'watchlist', 'wishlist', 'search']) { await go(page, tab); await page.waitForTimeout(80); await fits(tab); await page.screenshot({ path: path.join(OUT, `size-${label}-${tab}.png`) }); }
    await page.locator('#grid .card-main').first().click(); await page.waitForTimeout(400);
    const inside = async id => { const b = await page.locator(id).boundingBox(), over = await page.$eval(`${id} .sheet-scroll`, e => e.scrollWidth - e.clientWidth); assert.ok(b.y >= -1 && b.width <= w + 1 && b.y + b.height <= h + 1 && over <= 0, `${id} tient dans l’écran ${JSON.stringify(b)} ${over}`); await page.screenshot({ path: path.join(OUT, `size-${label}${id.replace('#', '-')}.png`) }); };
    await inside('#detailSheet'); await page.click('[data-act="editItem"]'); await page.waitForTimeout(400); await inside('#formSheet');
    const save = await page.locator('#saveButton').boundingBox(); assert.ok(save.x + save.width <= w && save.height >= 44, 'Enregistrer visible et assez grand');
    await page.click('#cancelForm'); await closeTop(page);
  });
}

await Promise.all(lanes);
await test('aucune erreur JavaScript ni violation de la protection', async () => {
  assert.deepEqual(problems.filter(p => !/favicon|net::ERR_INTERNET_DISCONNECTED|status of 503|SafetyCopyError: plein|Estimating resolution|Detected \d+ diacritics/.test(p)), []);
});

await browser.close();
const failed = results.filter(r => !r[0]);
console.log(`\n${results.length - failed.length}/${results.length} tests réussis`);
process.exit(failed.length ? 1 : 0);
