// Brouillon de la fiche en cours. iOS peut fermer l'app dès qu'on la quitte, par exemple pour
// aller copier un lien dans Safari : la fiche ouverte et les captures à traiter sont alors retrouvées.
// Le texte va dans localStorage (écriture immédiate), les captures dans une base à part de la collection.
const KEY = 'etagere.draft', DB = 'etagere-brouillon', STORE = 'files';
const MAX_AGE = 86_400_000;

async function withStore(mode, work) {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// Simple filet de sécurité : un échec ici ne doit jamais gêner la saisie.
export async function saveDraftFiles(files) {
  try {
    const records = await Promise.all(files.map(async f => ({ name: f.name || '', type: f.type, data: await f.arrayBuffer() })));
    await withStore('readwrite', s => s.put(records, 'queue'));
  } catch (error) { console.warn('Brouillon', error); }
}
export async function loadDraftFiles() {
  const records = await withStore('readonly', s => s.get('queue')).catch(() => null);
  return (records || []).map(r => new File([r.data], r.name, { type: r.type }));
}

export function saveDraft(draft) { try { localStorage.setItem(KEY, JSON.stringify({ ...draft, at: Date.now() })); } catch {} }
export function dropDraftText() { try { localStorage.removeItem(KEY); } catch {} }
export function clearDraft() { dropDraftText(); withStore('readwrite', s => { s.clear(); }).catch(() => {}); }

// Lu une seule fois : si la reprise échoue, l'app s'ouvre normalement la fois suivante.
export function takeDraft() {
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem(KEY)); } catch {}
  dropDraftText();
  return draft && Date.now() - draft.at < MAX_AGE ? draft : null;
}
