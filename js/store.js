// État partagé : fiches en mémoire, préférences, images affichées. Seul endroit qui écrit dans la base.
import * as db from './db.js';
import { sanitizeItem } from './model.js';
import { imageToBlob, loadImage, makeIllustration } from './images.js';

const TRASH_DAYS = 30, DAY = 86_400_000;
const PREFS = 'etagere.prefs', LAST_BACKUP = 'etagere.lastBackupAt', LAST_CHANGE = 'etagere.lastChangeAt';
export const HOME_SECTIONS = { doing: 'En cours', next: 'À découvrir', random: 'Au hasard', wishlist: 'Wishlist', recent: 'Ajouts récents', collections: 'Collections', year: 'Bilan' };

const readPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
const saved = readPrefs();
export const prefs = {
  theme: 'auto', online: null, tab: 'home', ...saved,
  watchlist: { type: 'all', status: 'todo', category: '', collection: '', starred: false, sort: 'recent', view: 'grid', ...saved.watchlist },
  wishlist: { status: 'todo', category: '', collection: '', starred: false, sort: 'recent', view: 'grid', ...saved.wishlist },
  home: { order: Object.keys(HOME_SECTIONS), hidden: [], ...saved.home }
};
prefs.home.order = [...new Set([...prefs.home.order.filter(k => HOME_SECTIONS[k]), ...Object.keys(HOME_SECTIONS)])];
export const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch {} };
const stampOf = key => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } };
const setStamp = key => { try { localStorage.setItem(key, String(Date.now())); } catch {} };

let all = [];
const listeners = [];
export const onChange = fn => listeners.push(fn);
const changed = () => { setStamp(LAST_CHANGE); listeners.forEach(fn => fn()); };
export const items = () => all.filter(i => !i.deletedAt);
export const trashed = () => all.filter(i => i.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
export const byId = id => all.find(i => i.id === id);
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export async function load() {
  const raw = await db.getAllItems();
  all = raw.map(sanitizeItem).filter(Boolean);
  // Le prototype gardait l'image d'origine dans la fiche (parfois plusieurs Mo) : la convertir.
  for (const old of raw.filter(i => i.imageBlob instanceof Blob)) {
    const item = all.find(i => i.id === old.id);
    if (!item || item.img) continue;
    try {
      const image = await loadImage(old.imageBlob).then(img => makeIllustration(img, null))
        .catch(async () => ({ data: await old.imageBlob.arrayBuffer(), type: old.imageBlob.type || 'image/jpeg' }));
      await write([{ item: { ...item, img: item.updatedAt }, image }]);
    } catch (error) { console.warn('Conversion d’image', item.id, error); }
  }
  const expired = all.filter(i => i.deletedAt && Date.now() - i.deletedAt > TRASH_DAYS * DAY).map(i => i.id);
  if (expired.length) await erase(expired);
}

async function write(changes) {
  await db.putAll(changes);
  const map = new Map(changes.map(c => [c.item.id, c.item]));
  all = all.map(i => { const next = map.get(i.id); map.delete(i.id); return next || i; }).concat([...map.values()]);
}
// Enregistre une fiche. image : { data, type } pour la remplacer, null pour la retirer, absente pour ne pas y toucher.
export async function save(item, image) {
  const now = Date.now();
  const next = { ...sanitizeItem(item), updatedAt: now };
  if (image) next.img = now; else if (image === null) next.img = 0;
  await write([{ item: next, image }]);
  changed();
  return next;
}
export async function saveMany(changes) { await write(changes); changed(); }
export const trash = item => save({ ...item, deletedAt: Date.now() });
export const untrash = item => save({ ...item, deletedAt: 0 });
export async function erase(ids) {
  await db.removeAll(ids);
  all = all.filter(i => !ids.includes(i.id));
}

// --- Images : chargées à l'approche de l'écran, libérées quand elles s'en éloignent ---
const urls = new Map(), MAX_URLS = 150;
const keyOf = item => (item.img ? `${item.img}@${encodeURIComponent(item.id)}` : '');
async function urlFor(key) {
  if (!urls.has(key)) {
    const image = await db.getImage(decodeURIComponent(key.slice(key.indexOf('@') + 1)));
    if (!image) return '';
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(imageToBlob(image)));
    if (urls.size > MAX_URLS * 1.5) trim(key);
  } else { const url = urls.get(key); urls.delete(key); urls.set(key, url); }
  return urls.get(key);
}
// Libère les images les plus anciennes qui ne sont plus affichées.
function trim(keep) {
  const shown = new Set([...document.images].map(i => i.src));
  for (const [key, url] of urls) {
    if (urls.size <= MAX_URLS) break;
    if (key !== keep && !shown.has(url)) { URL.revokeObjectURL(url); urls.delete(key); }
  }
}
async function show(img) {
  img.dataset.near = '1';
  await new Promise(r => setTimeout(r, 40)); // défilement rapide : ne pas charger ce qui ne fait que passer
  if (!img.dataset.near || !img.isConnected) return;
  try { const url = await urlFor(img.dataset.img); if (url && img.dataset.near) img.src = url; } catch (error) { console.warn('Image', error); }
}
const near = new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
  if (isIntersecting) { if (!target.hasAttribute('src')) show(target); } else { delete target.dataset.near; target.removeAttribute('src'); }
}), { rootMargin: '900px' });
export const imageHtml = item => { const key = keyOf(item); return `<img data-img="${key}"${urls.has(key) ? ` src="${urls.get(key)}"` : ''} alt="" decoding="async" draggable="false">`; };
// Sur une tablette ou dans une feuille, peu d'images : toutes chargées d'emblée.
export const showImages = root => root.querySelectorAll('img[data-img]').forEach(img => { if (!img.closest('#grid')) { if (!img.hasAttribute('src')) show(img); } else near.observe(img); });
export const imageBlob = async item => imageToBlob(await db.getImage(item.id));

// --- Sauvegarde ---------------------------------------------------------------
export const backupState = () => ({ last: stampOf(LAST_BACKUP), stale: stampOf(LAST_CHANGE) > stampOf(LAST_BACKUP) });
export const markBackedUp = () => setStamp(LAST_BACKUP);
export function backupNeeded() {
  const { last, stale } = backupState();
  return last ? stale && Date.now() - last > 14 * DAY : items().length >= 5;
}
