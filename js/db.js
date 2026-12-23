// Stockage local (IndexedDB). Une écriture n'est considérée comme réussie
// que lorsque la transaction est validée (oncomplete), pas à la simple
// réussite de la requête.

const DB_NAME = 'etagere-personnelle';
const DB_VERSION = 1;
const STORE = 'items';
let db = null;

export function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB indisponible')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const d = request.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      db = request.result;
      // Si une autre version de l'app s'ouvre (mise à jour), on libère la base.
      db.onversionchange = () => { db?.close(); db = null; };
      db.onclose = () => { db = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Base bloquée par un autre onglet. Ferme les autres onglets d’Étagère.'));
  });
}

let opening = null;
function ensureDb() {
  if (db) return Promise.resolve(db);
  opening ||= openDatabase().finally(() => { opening = null; });
  return opening;
}

// iOS coupe parfois la connexion quand l'app passe en arrière-plan : on rouvre et on réessaie une fois.
// (Sans risque de doublon : chaque écriture remplace la fiche de même identifiant.)
const connectionLost = error => ['InvalidStateError', 'UnknownError'].includes(error?.name);
async function transaction(mode, work) {
  try { return await runTransaction(await ensureDb(), mode, work); }
  catch (error) {
    if (!connectionLost(error)) throw error;
    try { db?.close(); } catch {}
    db = null;
    return runTransaction(await ensureDb(), mode, work);
  }
}

function runTransaction(d, mode, work) {
  return new Promise((resolve, reject) => {
    let result, tx;
    try { tx = d.transaction(STORE, mode, { durability: 'strict' }); }
    catch (error) {
      if (connectionLost(error)) { reject(error); return; }
      try { tx = d.transaction(STORE, mode); } catch (e) { reject(e); return; }
    }
    const store = tx.objectStore(STORE);
    tx.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    tx.onerror = () => reject(friendlyError(tx.error));
    tx.onabort = () => reject(friendlyError(tx.error || new Error('Écriture annulée')));
    try { result = work(store); } catch (error) { reject(error); try { tx.abort(); } catch {} }
  });
}

function friendlyError(error) {
  if (error && (error.name === 'QuotaExceededError' || /quota/i.test(error.message || ''))) {
    const e = new Error('Stockage de l’appareil plein : supprime quelques images ou libère de l’espace.');
    e.name = 'QuotaExceededError';
    return e;
  }
  return error || new Error('Erreur de stockage');
}

export const getAllItems = () => transaction('readonly', store => store.getAll());
export const putItem = item => transaction('readwrite', store => { store.put(item); });
export const deleteItem = id => transaction('readwrite', store => { store.delete(id); });
// Écrit plusieurs fiches de façon atomique : tout ou rien.
export const putItems = items => transaction('readwrite', store => { for (const item of items) store.put(item); });

export async function storageStatus() {
  const status = { persisted: null, usage: null, quota: null };
  try { if (navigator.storage?.persisted) status.persisted = await navigator.storage.persisted(); } catch {}
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      status.usage = e.usage ?? null; status.quota = e.quota ?? null;
    }
  } catch {}
  return status;
}

export async function requestPersistence() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return null; }
}
