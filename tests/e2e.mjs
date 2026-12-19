// Tests de bout en bout d'Étagère (Chromium + émulation iPhone).
// Lancer : python3 -m http.server 8123 (à la racine du projet), puis
//          NODE_PATH=$(npm root -g) node tests/e2e.mjs
import { createRequire } from 'module';
import assert from 'assert/strict';
import fs from 'fs';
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
async function waitToastGone(page) { await page.waitForFunction(() => !document.getElementById('toast').classList.contains('show'), null, { timeout: 8000 }).catch(() => {}); }

const { ctx, page } = await newPage();
await page.goto(BASE);
await page.waitForSelector('#emptyState:not([hidden])');

await test('ajout manuel d’un film, persistance après rechargement', async () => {
  await page.click('#addButton'); await page.click('#chooseManual');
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
  await page.click('#addButton'); await page.click('#chooseManual');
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
  await page.click('#addButton'); await page.click('#chooseManual');
  await page.fill('#itemName', 'dune : DEUXIEME partie');
  await page.click('#saveButton');
  assert.match(await page.textContent('#formError'), /déjà dans ta watchlist/);
  await page.click('#cancelForm');
  assert.equal(await dbCount(page), 2);
});

await test('cocher « terminé », filtre Terminés, annulation', async () => {
  await waitToastGone(page);
  const card = page.locator('.card', { hasText: 'Dune' });
  await card.locator('.check-btn').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.card-title')].some(t => t.textContent.includes('Dune')));
  await page.click('#statusToggle [data-status="done"]');
  let list = await items(page);
  assert.equal(list.length, 1); assert.ok(list[0].done);
  await page.click('#toastAction'); // Annuler
  await page.waitForFunction(() => document.querySelectorAll('#grid .card').length === 0);
  await page.click('#statusToggle [data-status="todo"]');
  list = await items(page);
  assert.ok(list.some(i => i.title.includes('Dune') && !i.done));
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
  await page.click('#bookChips [data-cat="roman"]');
  assert.equal((await items(page)).length, 0);
  await page.click('#typeSegments [data-type="all"]');
});

await test('import de 4 captures : lecture locale, propositions, recadrage, enregistrement', async () => {
  await page.click('#addButton');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#chooseCaptures')]);
  await chooser.setFiles([fx('film.png'), fx('book.png'), fx('manga.png'), fx('blank.jpg')]);
  await page.waitForSelector('#itemSheet[open]');
  assert.equal(await page.textContent('#queueInfo'), 'Capture 1 sur 4');

  // 1. Film
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'Interstellar');
  assert.equal(await page.inputValue('#itemCreator'), 'Christopher Nolan');
  assert.equal(await page.getAttribute('#typeSwitch [data-type="film"]', 'aria-checked'), 'true');
  assert.match(await page.textContent('#categoryHint'), /Film/);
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
  await page.waitForFunction(() => document.getElementById('queueInfo').textContent === 'Capture 2 sur 4');
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'Ainsi Parlait Zarathoustra');
  assert.equal(await page.inputValue('#itemCreator'), 'Friedrich Nietzsche');
  assert.equal(await page.getAttribute('#typeSwitch [data-type="book"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('#bookCatChips [data-cat="philosophie"]', 'aria-checked'), 'true');
  await page.screenshot({ path: path.join(OUT, 'import-book.png') });
  await page.click('#saveButton');

  // 3. Manga : on choisit un autre texte repéré, puis on corrige
  await page.waitForFunction(() => document.getElementById('queueInfo').textContent === 'Capture 3 sur 4');
  await page.waitForSelector('#analysis.done', { timeout: 60000 });
  assert.equal(await page.inputValue('#itemName'), 'One Piece');
  assert.equal(await page.getAttribute('#bookCatChips [data-cat="manga"]', 'aria-checked'), 'true');
  await page.fill('#itemName', 'One Piece — tome 105');
  await page.click('#saveButton');

  // 4. Photo sans texte : aucun titre inventé, on ignore
  await page.waitForFunction(() => document.getElementById('queueInfo').textContent === 'Capture 4 sur 4');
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
  assert.match(list[0].sub, /349,99 €.*amazon\.fr/);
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
  await page.click('#sortButton');
  await page.click('[data-sort="az"]');
  const titles = (await items(page)).map(i => i.title);
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })));
});

await test('suppression avec annulation', async () => {
  await waitToastGone(page);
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
  assert.match(await page.textContent('#statsGrid'), /à découvrir/);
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
  await fresh.page.waitForFunction(() => /Restauration/.test(document.getElementById('toastText').textContent));
  assert.match(await fresh.page.textContent('#toastText'), /6 ajoutée/);
  assert.equal(await dbCount(fresh.page), 6);
  await fresh.page.setInputFiles('#restoreInput', backupPath);
  await fresh.page.waitForFunction(() => /6 déjà à jour/.test(document.getElementById('toastText').textContent));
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
  await fresh.page.waitForFunction(() => /Restauration/.test(document.getElementById('toastText').textContent));
  assert.match(await fresh.page.textContent('#toastText'), /2 ajoutée.*1 ignorée/);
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
  await fresh.page.waitForFunction(async () => {
    let n = 0;
    for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length;
    return n >= 22;
  }, null, { timeout: 30000, polling: 500 });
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

await test('mise à jour : bandeau « Mettre à jour » quand une nouvelle version est publiée', async () => {
  const fresh = await newPage();
  try {
    await fresh.page.goto(BASE);
    await fresh.page.waitForTimeout(2500);
    assert.equal(await fresh.page.isVisible('#updateBanner'), false, 'pas de bandeau sans nouvelle version');
    await fresh.page.route('**/version.json*', r => r.fulfill({ contentType: 'application/json', body: '{"v":"99.0.0"}' }));
    // Retour dans l'app (comme en la rouvrant depuis l'écran d'accueil)
    await fresh.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await fresh.page.waitForSelector('#updateBanner:not([hidden])', { timeout: 5000 });
    await fresh.page.waitForTimeout(1000); // fin de l'animation d'arrivée
    const box = await fresh.page.locator('#updateButton').boundingBox();
    assert.ok(box.height >= 44 && box.y >= 0, 'bouton visible et assez grand');
    await Promise.all([fresh.page.waitForEvent('load', { timeout: 10000 }), fresh.page.click('#updateButton')]);
  } finally { await fresh.ctx.close(); }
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
