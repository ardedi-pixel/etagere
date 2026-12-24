// Tests unitaires des règles de données et de la sauvegarde : node tests/data.test.mjs
import assert from 'assert/strict';
import { sanitizeItem, normalizeUrl, normalizePrice, totalPrice, matchesSearch, sortItems, withStatus, withPrice, progressOf, findDuplicate, similarity, parseSpecs, specsText, categoriesFor } from '../js/model.js';
import { identify } from '../js/lookup.js';
import { buildBackup, readBackup } from '../js/backup.js';

let n = 0;
const t = async (name, fn) => { await fn(); n += 1; console.log(`✔ ${name}`); };
const bytes = (...b) => new Uint8Array(b).buffer;
const make = o => sanitizeItem({ id: 'a', type: 'film', name: 'Dune', createdAt: 1000, updatedAt: 2000, ...o });

await t('fiche : champs invalides écartés, valeurs bornées', () => {
  assert.equal(sanitizeItem(null), null);
  assert.equal(make({ type: 'constructor' }), null);
  assert.equal(make({ name: { a: 1 } }), null, 'un objet n’est pas un titre');
  assert.equal(make({ name: 'x'.repeat(999) }).name.length, 200);
  assert.equal(make({ type: 'book', category: { a: 1 } }).category, 'autre-livre');
  assert.equal(make({ url: 'javascript:alert(1)' }).url, '');
  assert.ok(make({ createdAt: 1e20, updatedAt: 1e20 }).updatedAt <= Date.now(), 'jamais de date future');
});
await t('liens et prix', () => {
  assert.equal(normalizeUrl('Regarde https://a.fr/x?y=1).'), 'https://a.fr/x?y=1');
  assert.equal(normalizeUrl('a.fr/x'), 'https://a.fr/x');
  assert.equal(normalizeUrl('pas un lien'), null);
  assert.equal(normalizePrice('12.5'), '12,50 €');
  assert.equal(totalPrice([{ price: '10,00 €' }, { price: '$100' }, { price: '1 299,00 €' }, { price: '5 CHF' }, { price: '' }, { price: 'à voir' }]), 1309);
});
await t('recherche et tri', () => {
  const list = [make({ id: '1', name: 'Tome 10' }), make({ id: '2', name: 'Été' }), make({ id: '3', name: 'Tome 9', createdAt: 3000 })];
  assert.ok(matchesSearch(list[1], 'ETE film')); assert.ok(!matchesSearch(list[0], 'été'));
  assert.deepEqual(sortItems(list, 'az').map(i => i.id), ['2', '3', '1']);
  assert.equal(sortItems(list, 'inconnu')[0].id, '3');
  const p = [['a', ''], ['b', '20 €'], ['c', '3 €']].map(([id, price]) => make({ id, price, type: 'wishlist' }));
  assert.deepEqual(sortItems(p, 'priceAsc').map(i => i.id), ['c', 'b', 'a']);
  assert.deepEqual(sortItems(p, 'priceDesc').map(i => i.id), ['b', 'c', 'a']);
});
await t('fiche de la version 2.3 : rien n’est perdu, nouveaux champs par défaut', () => {
  const old = make({ type: 'wishlist', name: 'Lampe', price: '20,00 €', url: 'https://a.fr/', notes: 'n', done: true });
  assert.deepEqual([old.status, old.done, old.priority, old.price, old.notes, old.collections], ['done', true, 1, '20,00 €', 'n', []]);
  assert.equal(make({ type: 'book', category: 'Cuisine' }).category, 'Cuisine', 'genre personnel conservé');
  assert.equal(make({ rating: 99 }).rating, 5);
  assert.deepEqual(make({ history: [{ date: 'hier', event: 'end' }, { date: '2026-02-01', event: 'end' }, null] }).history, [{ date: '2026-02-01', event: 'end' }]);
});
await t('statuts : dates notées, erreur du jour effacée, progression complétée', () => {
  const a = withStatus(make({ type: 'book', progress: { page: 10, pages: 90 } }), 'doing', '2026-01-01'), b = withStatus(a, 'done', '2026-01-09');
  assert.deepEqual(b.history.map(h => h.event), ['start', 'end']); assert.equal(b.progress.page, 90); assert.ok(b.done);
  assert.deepEqual(withStatus(withStatus(make({}), 'done', '2026-01-01'), 'todo', '2026-01-01').history, []);
  assert.equal(withStatus(withStatus(make({}), 'done', '2026-01-01'), 'todo', '2026-02-01').history.length, 1, 'un ancien visionnage reste');
  assert.equal(progressOf(make({ type: 'series', progress: { season: 2, episode: 4, episodes: 8 } })).ratio, .5);
});
await t('prix suivis, caractéristiques', () => {
  let p = make({ type: 'wishlist' });
  p = withPrice(p, '100,00 €', '2026-01-01'); p = withPrice(p, '100,00 €', '2026-01-05'); p = withPrice(p, '80,00 €', '2026-02-01');
  assert.deepEqual(p.prices.map(x => x.value), [100, 80]); assert.equal(p.price, '80,00 €');
  assert.equal(withPrice(p, '$70', '2026-03-01').prices.length, 2, 'autre monnaie : pas mélangée');
  assert.equal(specsText(parseSpecs('Poids : 2 kg\nn’importe quoi\nLien: a:b')), 'Poids : 2 kg\nLien : a:b');
});
await t('doublons : variantes reconnues, suites distinguées', () => {
  const has = (a, b) => Boolean(findDuplicate(make({ id: 'x', name: a }), [make({ id: 'y', name: b })]));
  assert.ok(has('Le Seigneur des Anneaux', 'SEIGNEUR DES ANNEAUX (Édition poche)')); assert.ok(has('Interstelar', 'Interstellar'));
  assert.ok(!has('Dune', 'Dune 2')); assert.ok(!has('One Piece tome 1', 'One Piece tome 2')); assert.ok(!has('Alien', 'Aliens dans le grenier'));
  assert.ok(similarity('>tranger Thing!', 'Stranger Things') >= .86, 'lettres mal lues');
  assert.ok(categoriesFor('book', [make({ type: 'book', category: 'Cuisine' })]).some(c => c.value === 'Cuisine'));
});
await t('sauvegarde → restauration : contenu identique, images à l’octet près', async () => {
  const pic = { data: bytes(255, 216, 0, 7), type: 'image/jpeg' };
  const items = [make({ img: 2000, notes: '« é » \n "x"', collections: ['Été'], rating: 4 }), make({ id: 'b', type: 'wishlist', price: '9,00 €', url: 'https://a.fr/', done: true })];
  const { file, count } = await buildBackup(items, async id => (id === 'a' ? pic : undefined));
  const text = await file.text(), r = readBackup(text, []);
  assert.equal(count, 2); assert.equal(r.added, 2); assert.deepEqual(r.changes.map(c => c.item), items);
  assert.deepEqual(new Uint8Array(r.changes[0].image.data), new Uint8Array(pic.data)); assert.equal(r.changes[1].image, null);
  assert.equal(readBackup(text, items).changes.length, 0, 'une seconde restauration ne change rien');
  assert.equal(readBackup(text, [{ ...items[0], deletedAt: 5000, updatedAt: 5000 }, items[1]]).added, 1, 'fiche à la corbeille : reprise');
  const broken = readBackup(text.replace('Dune', 'Dvne'), []);
  assert.equal(broken.added, 1); assert.equal(broken.invalid, 1, 'fiche abîmée repérée par son empreinte');
});
await t('sauvegardes de la 2.3 (image dans la fiche) et du prototype', async () => {
  const v2 = JSON.stringify({ app: 'etagere-personnelle', version: 2, items: [{ ...make({}), image: { type: 'image/png', data: 'data:image/png;base64,AQID' } }] });
  const r = readBackup(v2, []);
  assert.deepEqual(new Uint8Array(r.changes[0].image.data), new Uint8Array([1, 2, 3])); assert.ok(r.changes[0].item.img);
  const { file } = await buildBackup([{ ...make({}), imageBlob: new Blob([bytes(1, 2, 3)], { type: 'image/png' }) }], async () => null);
  assert.deepEqual(new Uint8Array(readBackup(await file.text(), []).changes[0].image.data), new Uint8Array([1, 2, 3]));
});
await t('la version la plus récente d’une fiche l’emporte, dans les deux sens', async () => {
  const { file } = await buildBackup([make({ name: 'Ancien', updatedAt: 2000 })], async () => null);
  assert.equal(readBackup(await file.text(), [make({ updatedAt: 3000 })]).changes.length, 0);
  assert.equal(readBackup(await file.text(), [make({ updatedAt: 1500 })]).updated, 1);
});
await t('fichiers refusés sans rien modifier', () => {
  assert.throws(() => readBackup('{"app":"etagere-pers', []), /incomplet/);
  assert.throws(() => readBackup('null', []), /Étagère/);
  assert.throws(() => readBackup('{"app":"etagere-personnelle","version":4,"items":[]}', []), /plus récente/);
  const r = readBackup(JSON.stringify({ app: 'etagere-personnelle', items: [null, 5, { id: 'x', type: 'film', name: 'ok' }, { id: 'y', type: 'film', name: 'img', image: { data: 'data:image/jpeg;base64,@@@' } }] }), []);
  assert.equal(r.added, 1); assert.equal(r.invalid, 3);
});
await t('films : bonne fiche choisie, affiche verticale seulement, titre incertain écarté', async () => {
  // Réponses au format de Wikipédia (l'original n'est pas contacté pendant les tests).
  const calls = [], real = globalThis.fetch;
  const page = (key, title, description) => ({ key, title, description });
  const answers = [
    [/fr\.wikipedia.*search/, { pages: [page('Interstellar', 'Interstellar', 'film de Christopher Nolan, sorti en 2014'), page('Interstellar_(BO)', 'Interstellar (bande originale)', 'album de Hans Zimmer'), page('Autre_(film)', 'Autre (film, 2001)', 'film de Quelqu’un, sorti en 2001')] }],
    [/en\.wikipedia.*search/, { pages: [] }],
    [/links\/language/, [{ code: 'de', key: 'X' }, { code: 'en', key: 'Interstellar_(film)' }]],
    [/summary/, { originalimage: { source: 'https://upload.wikimedia.org/a.jpg', width: 250, height: 370 }, thumbnail: { source: 'https://upload.wikimedia.org/t.jpg' } }]
  ];
  globalThis.fetch = async url => { calls.push(url); return { ok: true, status: 200, json: async () => answers.find(([re]) => re.test(url))[1] }; };
  try {
    const m = await identify('film', { title: 'Interstelar' });
    assert.deepEqual([m.title, m.creator, m.cover], ['Interstellar', 'Christopher Nolan', 'https://upload.wikimedia.org/a.jpg']); assert.ok(calls.length <= 5, `${calls.length} requêtes`);
    assert.equal(await identify('film', { title: 'Tout autre chose' }), null, 'dans le doute, rien');
    assert.equal(await identify('wishlist', { title: 'Lampe' }), null, 'jamais pour un article');
    answers[3][1].originalimage = { source: 'x', width: 500, height: 200 }; assert.equal((await identify('film', { title: 'Interstellar' })).cover, '', 'un logo n’est pas une affiche');
  } finally { globalThis.fetch = real; }
});
console.log(`\n${n} tests de données réussis`);
