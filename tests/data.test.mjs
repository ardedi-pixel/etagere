// Tests unitaires des règles de données et de la sauvegarde : node tests/data.test.mjs
import assert from 'assert/strict';
import { sanitizeItem, normalizeUrl, normalizePrice, totalPrice, matchesSearch, sortItems } from '../js/model.js';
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
  assert.equal(make({ type: 'book', category: 'toString' }).category, 'autre-livre');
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
await t('sauvegarde → restauration : contenu identique, images à l’octet près', async () => {
  const items = [make({ image: { data: bytes(255, 216, 0, 7), type: 'image/jpeg' }, notes: '« é » \n "x"' }), make({ id: 'b', type: 'wishlist', price: '9,00 €', url: 'https://a.fr/', done: true })];
  const { file, count } = await buildBackup(items);
  assert.equal(count, 2);
  const r = readBackup(await file.text(), []);
  assert.equal(r.added, 2); assert.deepEqual(r.changes, items);
  const again = readBackup(await file.text(), items);
  assert.equal(again.changes.length, 0, 'une seconde restauration ne change rien');
});
await t('image du prototype pas encore convertie : présente dans la sauvegarde', async () => {
  const { file } = await buildBackup([{ ...make({}), image: null, legacyBlob: new Blob([bytes(1, 2, 3)], { type: 'image/png' }) }]);
  assert.deepEqual(new Uint8Array(readBackup(await file.text(), []).changes[0].image.data), new Uint8Array([1, 2, 3]));
});
await t('la version la plus récente d’une fiche l’emporte, dans les deux sens', async () => {
  const { file } = await buildBackup([make({ name: 'Ancien', updatedAt: 2000 })]);
  assert.equal(readBackup(await file.text(), [make({ updatedAt: 3000 })]).changes.length, 0);
  assert.equal(readBackup(await file.text(), [make({ updatedAt: 1500 })]).updated, 1);
});
await t('fichiers refusés sans rien modifier', () => {
  assert.throws(() => readBackup('{"app":"etagere-pers', []), /lisible/);
  assert.throws(() => readBackup('null', []), /Étagère/);
  assert.throws(() => readBackup('{"app":"etagere-personnelle","version":3,"items":[]}', []), /plus récente/);
  const r = readBackup(JSON.stringify({ app: 'etagere-personnelle', items: [null, 5, { id: 'x', type: 'film', name: 'ok' }, { id: 'y', type: 'film', name: 'img', image: { data: 'data:image/jpeg;base64,@@@' } }] }), []);
  assert.equal(r.added, 1); assert.equal(r.invalid, 3);
});
console.log(`\n${n} tests de données réussis`);
