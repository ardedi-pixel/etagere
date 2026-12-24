// Stockage local (IndexedDB). Une écriture n'est réussie que lorsque la transaction est validée.
//   items  : les fiches, sans image (toutes en mémoire : léger même avec des milliers de fiches)
//   images : une image par fiche, lue seulement quand elle s'affiche
const DB_NAME = 'etagere-personnelle', DB_VERSION = 2;
const COPY_NAME = 'etagere-securite'; // copie complète faite avant chaque changement de structure
const COPY_DAYS = 60;
let db = null, opening = null;

const promised = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const finished = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error || new Error('Écriture annulée'));
});

export class SafetyCopyError extends Error {}

export async function openDatabase() {
  if (!('indexedDB' in window)) throw new Error('IndexedDB indisponible');
  const before = await promised(indexedDB.open(DB_NAME)); // sans numéro : ouvre la base telle qu'elle est
  let count = null;
  try {
    if (before.version < DB_VERSION && before.objectStoreNames.contains('items')) {
      const items = await promised(before.transaction('items').objectStore('items').getAll());
      if (items.length) {
        try { await makeSafetyCopy(items, before.version); }
        catch (error) { throw new SafetyCopyError(error?.message || 'copie impossible'); }
        count = items.length;
      }
    }
  } finally { before.close(); }

  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => upgrade(request.result, request.transaction);
  db = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Ferme les autres onglets d’Étagère, puis rouvre l’app.'));
  });
  db.onversionchange = () => { db?.close(); db = null; };
  db.onclose = () => { db = null; };
  if (count !== null) {
    const after = await promised(db.transaction('items').objectStore('items').count());
    if (after < count) throw new Error(`${count - after} fiche(s) manquante(s) après la mise à jour. La copie de sécurité est intacte.`);
  }
  return db;
}

// Une seule transaction : si quoi que ce soit échoue, la base reste exactement comme avant.
function upgrade(d, tx) {
  if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
  if (d.objectStoreNames.contains('images')) return;
  const images = d.createObjectStore('images', { keyPath: 'id' });
  const request = tx.objectStore('items').openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const { image, ...item } = cursor.value;
    if (image?.data instanceof ArrayBuffer) {
      images.put({ id: item.id, data: image.data, type: image.type || 'image/jpeg' });
      cursor.update({ ...item, img: Number(item.updatedAt) || 1 });
    }
    cursor.continue();
  };
}

// --- Copie de sécurité -------------------------------------------------------
async function openCopies() {
  const request = indexedDB.open(COPY_NAME, 1);
  request.onupgradeneeded = () => { request.result.createObjectStore('items', { keyPath: 'id' }); request.result.createObjectStore('meta'); };
  return promised(request);
}
async function makeSafetyCopy(items, version) {
  const d = await openCopies();
  try {
    const tx = d.transaction(['items', 'meta'], 'readwrite'), done = finished(tx);
    tx.objectStore('items').clear();
    for (const item of items) tx.objectStore('items').put(item);
    tx.objectStore('meta').put({ at: Date.now(), count: items.length, version }, 'copy');
    await done;
    // Relire la copie avant de s'y fier : même nombre de fiches, images de même taille.
    const copy = new Map((await promised(d.transaction('items').objectStore('items').getAll())).map(i => [i.id, i]));
    const size = i => i?.image?.data?.byteLength || i?.imageBlob?.size || 0;
    if (!items.every(i => copy.has(i.id) && size(copy.get(i.id)) === size(i))) throw new Error('copie incomplète');
  } finally { d.close(); }
}
export async function safetyCopyInfo() {
  const d = await openCopies();
  try {
    const info = await promised(d.transaction('meta').objectStore('meta').get('copy'));
    if (!info) return null;
    if (Date.now() - info.at < COPY_DAYS * 86_400_000) return info;
    const tx = d.transaction(['items', 'meta'], 'readwrite'), done = finished(tx);
    tx.objectStore('items').clear(); tx.objectStore('meta').clear();
    await done;
    return null;
  } finally { d.close(); }
}
export async function readSafetyCopy() {
  const d = await openCopies();
  try { return await promised(d.transaction('items').objectStore('items').getAll()); } finally { d.close(); }
}
// Fiches telles quelles, même si la mise à jour de la base n'a pas pu se faire.
export async function readRaw() {
  const d = await promised(indexedDB.open(DB_NAME));
  try { return d.objectStoreNames.contains('items') ? await promised(d.transaction('items').objectStore('items').getAll()) : []; } finally { d.close(); }
}

// --- Lecture et écriture -----------------------------------------------------
function ensureDb() {
  if (db) return Promise.resolve(db);
  opening ||= openDatabase().finally(() => { opening = null; });
  return opening;
}

// iOS coupe parfois la connexion quand l'app passe en arrière-plan : on rouvre et on réessaie une fois.
// (Sans risque de doublon : chaque écriture remplace la fiche de même identifiant.)
const connectionLost = error => ['InvalidStateError', 'UnknownError'].includes(error?.name);
async function transaction(stores, mode, work) {
  try { return await runTransaction(await ensureDb(), stores, mode, work); }
  catch (error) {
    if (!connectionLost(error)) throw friendlyError(error);
    try { db?.close(); } catch {}
    db = null;
    return runTransaction(await ensureDb(), stores, mode, work);
  }
}
async function runTransaction(d, stores, mode, work) {
  let tx;
  try { tx = d.transaction(stores, mode, { durability: 'strict' }); }
  catch (error) { if (connectionLost(error)) throw error; tx = d.transaction(stores, mode); }
  const done = finished(tx);
  let result;
  try { result = work(tx); } catch (error) { done.catch(() => {}); try { tx.abort(); } catch {} throw error; }
  await done;
  return result?.result;
}
function friendlyError(error) {
  if (error?.name !== 'QuotaExceededError' && !/quota/i.test(error?.message || '')) return error || new Error('Erreur de stockage');
  return Object.assign(new Error('Stockage de l’appareil plein : supprime quelques images ou libère de l’espace.'), { name: 'QuotaExceededError' });
}

export const getAllItems = () => transaction(['items'], 'readonly', tx => tx.objectStore('items').getAll());
export const getImage = id => transaction(['images'], 'readonly', tx => tx.objectStore('images').get(id));
// Écrit fiches et images ensemble : tout ou rien. image : { data, type }, null (retirer) ou absente (inchangée).
export const putAll = changes => transaction(['items', 'images'], 'readwrite', tx => {
  for (const { item, image } of changes) {
    tx.objectStore('items').put(item);
    if (image) tx.objectStore('images').put({ id: item.id, data: image.data, type: image.type });
    else if (image === null) tx.objectStore('images').delete(item.id);
  }
});
export const removeAll = ids => transaction(['items', 'images'], 'readwrite', tx => {
  for (const id of ids) { tx.objectStore('items').delete(id); tx.objectStore('images').delete(id); }
});

export async function storageStatus() {
  const status = { persisted: null, usage: null };
  try { status.persisted = await navigator.storage.persisted(); } catch {}
  try { status.usage = (await navigator.storage.estimate()).usage ?? null; } catch {}
  return status;
}
export async function requestPersistence() {
  try { return await navigator.storage.persisted() || await navigator.storage.persist(); } catch { return null; }
}
