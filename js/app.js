import { openDatabase, getAllItems, putItem, putItems, deleteItem, storageStatus, requestPersistence } from './db.js';
import { loadImage, drawToCanvas, makeIllustration, imageToBlob, arrayBufferToDataUrl, dataUrlToImage } from './images.js';
import { analyze, BOOK_CATEGORIES, fold, parsePrice, priceToNumber } from './recognize.js';
import { readText, warmUp } from './ocr.js';
import { suggestCrop } from './crop.js';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------
const TYPES = {
  film: { label: 'Film', done: 'Déjà vu', creator: 'Réalisation' },
  series: { label: 'Série', done: 'Déjà vue', creator: 'Création' },
  book: { label: 'Livre', done: 'Déjà lu', creator: 'Auteur' },
  wishlist: { label: 'Wishlist', done: 'Déjà acheté', creator: '' }
};
const WATCH_TYPES = ['film', 'series', 'book'];
const BOOK_LABELS = Object.fromEntries(BOOK_CATEGORIES.map(c => [c.value, c.label]));
const SORTS = [
  { value: 'recent', label: 'Récents' },
  { value: 'oldest', label: 'Anciens' },
  { value: 'az', label: 'A → Z' },
  { value: 'za', label: 'Z → A' },
  { value: 'priceAsc', label: 'Prix ↑', wishlist: true },
  { value: 'priceDesc', label: 'Prix ↓', wishlist: true }
];
const LS = {
  prefs: 'etagere.prefs',
  lastBackup: 'etagere.lastBackupAt',
  lastChange: 'etagere.lastChangeAt'
};
const MAX_FILE = 40 * 1024 * 1024;
const DAY = 86_400_000;

const ICONS = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 11.1a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>'
};
// Couvertures des fiches sans image : teintes unies et sourdes.
const TONES = ['#3c4854', '#4c443a', '#3e493f', '#54403f', '#45415a', '#2f494c'];

// ---------------------------------------------------------------------------
// État
// ---------------------------------------------------------------------------
const prefs = Object.assign({ space: 'watchlist', type: 'all', bookCat: 'all', status: 'todo', sort: 'recent' }, readJson(LS.prefs));
const state = {
  items: [],
  search: '',
  imageUrls: new Map(),
  form: null,
  queue: [],
  queueIndex: 0,
  queueSpace: 'watchlist',
  ocrRunning: false,
  backupFile: null,
  toastTimer: null,
  settleTimer: null
};

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
function readJson(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } }
function savePrefs() { try { localStorage.setItem(LS.prefs, JSON.stringify(prefs)); } catch {} }
function lsNumber(key) { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } }
function lsSet(key, value) { try { localStorage.setItem(key, String(value)); } catch {} }

const esc = (v = '') => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
const formatDate = ts => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const formatMoney = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

export function extractUrl(text = '') {
  const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[),.;!?»]+$/, '') : '';
}

// Normalise un lien saisi par l'utilisateur. Renvoie '' (vide), une URL valide, ou null (invalide).
export function normalizeUrl(value) {
  let v = String(value || '').trim();
  if (!v) return '';
  const found = extractUrl(v);
  if (found) v = found;
  else if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) v = `https://${v}`;
  try {
    const url = new URL(v);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch { return null; }
}

function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }

function normalizePrice(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^\d+([.,]\d{1,2})?\s*(€|eur)?$/i.test(v)) return parsePrice(/€|eur/i.test(v) ? v : `${v} €`) || v;
  return v.slice(0, 30);
}

// Valide et normalise une fiche (base locale, restauration). Renvoie null si inutilisable.
function sanitizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '');
  if (!TYPES[type]) return null;
  const name = String(raw.name || '').trim().slice(0, 200);
  const id = String(raw.id || '').trim().slice(0, 100);
  if (!name || !id) return null;
  let category = type;
  if (type === 'book') category = BOOK_LABELS[raw.category] ? raw.category : 'autre-livre';
  const url = normalizeUrl(raw.url) || '';
  const createdAt = Number(raw.createdAt) > 0 ? Number(raw.createdAt) : Date.now();
  const updatedAt = Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : createdAt;
  let image = null;
  if (raw.image?.data instanceof ArrayBuffer) image = { data: raw.image.data, type: String(raw.image.type || 'image/jpeg') };
  return {
    id, type, category, name,
    creator: type === 'wishlist' ? '' : String(raw.creator || '').trim().slice(0, 120),
    price: type === 'wishlist' ? String(raw.price || '').trim().slice(0, 30) : '',
    url,
    notes: String(raw.notes || '').trim().slice(0, 1000),
    done: Boolean(raw.done),
    image,
    createdAt, updatedAt
  };
}

function markChanged() {
  lsSet(LS.lastChange, Date.now());
  state.backupFile = null;
}

// ---------------------------------------------------------------------------
// Messages : dans la feuille ouverte s'il y en a une, sinon en bas de l'écran.
// Réservés aux erreurs et à l'annulation : un succès se voit déjà à l'écran.
// ---------------------------------------------------------------------------
function notify(message, { error = false } = {}) {
  if ($('itemSheet').open) $('formError').textContent = message;
  else if ($('dataSheet').open) { $('dataMessage').textContent = message; $('dataMessage').classList.toggle('error', error); }
  else toast(message, { error });
}
function toast(message, { action, onAction, error = false } = {}) {
  const el = $('toast');
  $('toastText').textContent = message;
  const btn = $('toastAction');
  btn.hidden = !action;
  btn.textContent = action || '';
  btn.onclick = action ? () => { hideToast(); onAction?.(); } : null;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(hideToast, action ? 5000 : 4000);
}
function hideToast() { $('toast').classList.remove('show'); }
function reportError(error, fallback = 'Une erreur est survenue.') {
  console.error(error);
  notify(error?.message && error.name === 'QuotaExceededError' ? error.message : `${fallback}${error?.message ? ` (${error.message})` : ''}`, { error: true });
}

// ---------------------------------------------------------------------------
// Feuilles (dialogues)
// ---------------------------------------------------------------------------
function openSheet(id) {
  const d = $(id);
  hideToast();
  if (!d.open) d.showModal();
}
function closeSheet(id) {
  const d = $(id);
  if (d.open) d.close();
}
document.querySelectorAll('dialog').forEach(d => {
  // Toucher le fond ferme la feuille (jamais la fiche en cours d'édition).
  d.addEventListener('click', e => { if (e.target === d && d.id !== 'itemSheet') d.close(); });
  d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => d.close()));
});

// Le clavier de l'iPhone recouvre la page sans la redimensionner : on réduit la feuille d'autant.
if (window.visualViewport) {
  const fit = () => {
    const covered = window.innerHeight - visualViewport.height;
    const keyboard = visualViewport.scale === 1 && covered > 120 ? Math.round(covered) : 0;
    document.documentElement.style.setProperty('--keyboard', `${keyboard}px`);
    if (keyboard && document.activeElement?.closest?.('#formScroll')) document.activeElement.scrollIntoView({ block: 'nearest' });
  };
  visualViewport.addEventListener('resize', fit);
}

// ---------------------------------------------------------------------------
// Images (URL locales mises en cache)
// ---------------------------------------------------------------------------
function imageUrl(item) {
  if (!item.image?.data) return '';
  const cached = state.imageUrls.get(item.id);
  if (cached && cached.key === item.image.data) return cached.url;
  if (cached) URL.revokeObjectURL(cached.url);
  const url = URL.createObjectURL(imageToBlob(item.image));
  state.imageUrls.set(item.id, { key: item.image.data, url });
  return url;
}
function dropImageUrl(id) {
  const cached = state.imageUrls.get(id);
  if (cached) { URL.revokeObjectURL(cached.url); state.imageUrls.delete(id); }
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------
function inSpace(item) { return prefs.space === 'wishlist' ? item.type === 'wishlist' : item.type !== 'wishlist'; }

// Fiches correspondant à l'espace, au type et à la recherche, quel que soit le statut.
function matchingItems() {
  const q = fold(state.search.trim());
  return state.items.filter(item => {
    if (!inSpace(item)) return false;
    if (prefs.space === 'watchlist') {
      if (prefs.type !== 'all' && item.type !== prefs.type) return false;
      if (prefs.type === 'book' && prefs.bookCat !== 'all' && item.category !== prefs.bookCat) return false;
    }
    if (q) {
      const hay = fold(`${item.name} ${item.creator} ${item.notes} ${categoryLabel(item)} ${hostOf(item.url)}`);
      if (!q.split(/\s+/).every(word => hay.includes(word))) return false;
    }
    return true;
  });
}

function sortItems(items) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true });
  const price = i => { const n = priceToNumber(i.price); return Number.isFinite(n) && i.price ? n : null; };
  const sorters = {
    recent: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    az: byName,
    za: (a, b) => byName(b, a),
    priceAsc: (a, b) => (price(a) ?? Infinity) - (price(b) ?? Infinity) || byName(a, b),
    priceDesc: (a, b) => (price(b) ?? -Infinity) - (price(a) ?? -Infinity) || byName(a, b)
  };
  return items.sort(sorters[currentSort()] || sorters.recent);
}

function currentSort() {
  const s = SORTS.find(x => x.value === prefs.sort);
  return s && (!s.wishlist || prefs.space === 'wishlist') ? s.value : 'recent';
}

function categoryLabel(item) {
  if (item.type === 'book') return `Livre · ${BOOK_LABELS[item.category] || 'Autre'}`;
  if (item.type === 'wishlist') return hostOf(item.url) || 'À acheter';
  return TYPES[item.type].label;
}

function render() {
  const watch = prefs.space === 'watchlist';
  $('spaceTitle').textContent = watch ? 'Watchlist' : 'Wishlist';
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.space === prefs.space;
    t.classList.toggle('active', on);
    if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  $('typeSegments').hidden = !watch;
  $('typeSegments').querySelectorAll('button').forEach(b => {
    b.classList.toggle('active', b.dataset.type === prefs.type);
    b.setAttribute('aria-pressed', b.dataset.type === prefs.type);
  });
  // Rien à chercher ni à trier tant que l'espace est vide.
  $('controls').hidden = !state.items.some(inSpace);
  renderBookChips();
  $('sortSelect').innerHTML = SORTS.filter(s => !s.wishlist || !watch)
    .map(s => `<option value="${s.value}"${s.value === currentSort() ? ' selected' : ''}>${esc(s.label)}</option>`).join('');
  $('dataDot').hidden = !backupNeeded();
  renderGrid();
}

function renderBookChips() {
  const show = prefs.space === 'watchlist' && prefs.type === 'book';
  $('bookChips').hidden = !show;
  if (!show) return;
  // Seulement les catégories utilisées (et celle qui est sélectionnée).
  const used = new Set(state.items.filter(i => i.type === 'book').map(i => i.category));
  const chips = [{ value: 'all', label: 'Tous' }, ...BOOK_CATEGORIES.filter(c => used.has(c.value) || c.value === prefs.bookCat)];
  $('bookChips').innerHTML = chips.map(c => `<button type="button" class="chip ${prefs.bookCat === c.value ? 'active' : ''}" aria-pressed="${prefs.bookCat === c.value}" data-cat="${c.value}">${esc(c.label)}</button>`).join('');
}

const totalPrice = items => items.reduce((sum, i) => { const n = priceToNumber(i.price); return i.price && Number.isFinite(n) ? sum + n : sum; }, 0);

function renderCounts(items) {
  const watch = prefs.space === 'watchlist';
  const done = items.filter(i => i.done).length;
  const labels = { todo: watch ? 'À découvrir' : 'À acheter', done: watch ? 'Terminés' : 'Achetés', all: 'Tout' };
  const counts = { todo: items.length - done, done };
  $('statusToggle').querySelectorAll('button').forEach(b => {
    const s = b.dataset.status;
    b.innerHTML = `${labels[s]}${s in counts ? ` <span>${counts[s]}</span>` : ''}`;
    b.classList.toggle('active', s === prefs.status);
    b.setAttribute('aria-pressed', s === prefs.status);
  });
  const total = watch ? 0 : totalPrice(items.filter(i => !i.done));
  $('summary').textContent = total ? formatMoney(total) : '';
}

function plainCover(item) {
  if (item.type === 'wishlist') return `<span class="plain">${ICONS.bag}</span>`;
  let h = 0;
  for (const c of item.name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `<span class="plain" style="background:${TONES[h % TONES.length]}"><b>${esc(item.name)}</b>${item.creator ? `<small>${esc(item.creator)}</small>` : ''}</span>`;
}

function doneLabel(item) {
  if (item.type === 'wishlist') return item.done ? 'Remettre à acheter' : 'Marquer comme acheté';
  return item.done ? 'Remettre à découvrir' : 'Marquer comme terminé';
}

function cardHtml(item) {
  const product = item.type === 'wishlist';
  const src = imageUrl(item);
  const sub = product ? item.price : item.creator;
  return `<article class="card ${product ? 'product' : ''} ${item.done ? 'done' : ''}" data-id="${esc(item.id)}">
    <button type="button" class="card-main" data-act="open">
      <span class="cover ${src ? 'has-image' : ''}">${src ? `<img src="${src}" alt="" loading="lazy" decoding="async">` : plainCover(item)}</span>
      <span class="card-text">
        <span class="card-title">${esc(item.name)}</span>
        ${sub ? `<span class="card-sub">${esc(sub)}</span>` : ''}
        ${product ? '' : `<span class="card-cat">${esc(categoryLabel(item))}</span>`}
      </span>
    </button>
    <button type="button" class="check-btn" data-act="toggle" aria-pressed="${item.done}" aria-label="${esc(doneLabel(item))} : ${esc(item.name)}"><span>${ICONS.check}</span></button>
    ${product && item.url ? `<a class="link-badge" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Page d’achat de ${esc(item.name)}"><span>${esc(hostOf(item.url))}</span>${ICONS.external}</a>` : ''}
  </article>`;
}

function renderGrid() {
  clearTimeout(state.settleTimer);
  const matching = matchingItems();
  renderCounts(matching);
  const items = sortItems(matching.filter(i => prefs.status === 'all' || i.done === (prefs.status === 'done')));
  $('grid').innerHTML = items.map(cardHtml).join('');
  const empty = items.length === 0;
  $('emptyState').hidden = !empty;
  $('grid').hidden = empty;
  if (!empty) return;
  const searching = Boolean(state.search.trim());
  const anyInSpace = state.items.some(inSpace);
  const watch = prefs.space === 'watchlist';
  $('emptyTitle').textContent = searching ? 'Aucun résultat' : anyInSpace ? 'Rien ici' : watch ? 'Ta watchlist est vide' : 'Ta wishlist est vide';
  $('emptyText').textContent = searching ? 'Essaie un autre mot, ou change de filtre.' : anyInSpace ? 'Aucune fiche avec ces filtres.' : watch ? 'Ajoute un film, une série ou un livre, à la main ou depuis une capture d’écran.' : 'Ajoute un article, à la main ou depuis une capture d’écran.';
  $('emptyAdd').hidden = searching || anyInSpace;
  $('installHint').hidden = state.items.length > 0 || !isIOS() || isStandalone();
}

// ---------------------------------------------------------------------------
// Navigation, filtres, recherche, tri
// ---------------------------------------------------------------------------
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
  if (prefs.space === tab.dataset.space) { window.scrollTo({ top: 0 }); return; }
  prefs.space = tab.dataset.space;
  clearSearch(); savePrefs(); render(); window.scrollTo({ top: 0 });
}));
$('typeSegments').addEventListener('click', e => {
  const b = e.target.closest('[data-type]'); if (!b) return;
  prefs.type = b.dataset.type; prefs.bookCat = 'all'; savePrefs(); render();
});
$('bookChips').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  prefs.bookCat = b.dataset.cat; savePrefs(); render();
});
$('statusToggle').addEventListener('click', e => {
  const b = e.target.closest('[data-status]'); if (!b) return;
  prefs.status = b.dataset.status; savePrefs(); render();
});
$('searchInput').addEventListener('input', e => {
  state.search = e.target.value;
  $('clearSearch').hidden = !state.search;
  renderGrid();
});
$('clearSearch').addEventListener('click', () => {
  clearSearch(); renderGrid(); $('searchInput').focus();
});
function clearSearch() { state.search = ''; $('searchInput').value = ''; $('clearSearch').hidden = true; }
$('sortSelect').addEventListener('change', e => { prefs.sort = e.target.value; savePrefs(); renderGrid(); });

// Actions sur les cartes (délégation)
$('grid').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('.card');
  const item = state.items.find(i => i.id === card?.dataset.id);
  if (!item) return;
  if (btn.dataset.act === 'toggle') await toggleDone(item);
  else openForm({ mode: 'edit', item });
});

// La fiche cochée reste en place un instant (un second toucher annule), puis change de liste.
async function toggleDone(item) {
  const updated = { ...item, done: !item.done, updatedAt: Date.now() };
  try { await putItem(updated); }
  catch (error) { reportError(error, 'Modification non enregistrée.'); return; }
  markChanged();
  replaceItem(updated);
  const card = $('grid').querySelector(`[data-id="${CSS.escape(item.id)}"]`);
  card?.classList.toggle('done', updated.done);
  const btn = card?.querySelector('.check-btn');
  btn?.setAttribute('aria-pressed', updated.done);
  btn?.setAttribute('aria-label', `${doneLabel(updated)} : ${updated.name}`);
  renderCounts(matchingItems());
  $('dataDot').hidden = !backupNeeded();
  clearTimeout(state.settleTimer);
  if (prefs.status !== 'all') state.settleTimer = setTimeout(renderGrid, 1500);
}

function replaceItem(item) {
  const i = state.items.findIndex(x => x.id === item.id);
  if (i >= 0) state.items[i] = item; else state.items.push(item);
}

async function removeItem(item) {
  try {
    await deleteItem(item.id);
    markChanged();
    state.items = state.items.filter(i => i.id !== item.id);
    dropImageUrl(item.id);
    render();
    toast(`« ${item.name.slice(0, 40)} » supprimé`, {
      action: 'Annuler',
      onAction: async () => {
        try { await putItem(item); markChanged(); replaceItem(item); render(); }
        catch (error) { reportError(error, 'Restauration impossible.'); }
      }
    });
  } catch (error) { reportError(error, 'Suppression impossible.'); }
}

// ---------------------------------------------------------------------------
// Ajout
// ---------------------------------------------------------------------------
function startAdd() {
  const type = prefs.space === 'wishlist' ? 'wishlist' : (WATCH_TYPES.includes(prefs.type) ? prefs.type : 'film');
  openForm({ mode: 'new', type, category: prefs.type === 'book' && prefs.bookCat !== 'all' ? prefs.bookCat : undefined });
}
$('addButton').addEventListener('click', startAdd);
$('emptyAdd').addEventListener('click', startAdd);
$('chooseCaptures').addEventListener('click', () => {
  warmUp();
  $('captureInput').click();
});
$('captureInput').addEventListener('change', e => {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  const images = files.filter(f => (f.type || '').startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name || ''));
  const tooBig = images.filter(f => f.size > MAX_FILE);
  const usable = images.filter(f => f.size <= MAX_FILE);
  if (files.length && !usable.length) { notify(tooBig.length ? 'Image trop lourde (40 Mo max).' : 'Choisis des fichiers image.', { error: true }); return; }
  if (!usable.length) return;
  startQueue(usable);
  if (tooBig.length) notify(`${plural(tooBig.length, 'image ignorée', 'images ignorées')} (plus de 40 Mo).`);
});

// ---------------------------------------------------------------------------
// Fiche (formulaire)
// ---------------------------------------------------------------------------
const form = {
  el: $('itemForm'),
  name: $('itemName'), creator: $('itemCreator'), price: $('itemPrice'), url: $('itemUrl'), notes: $('itemNotes'), done: $('itemDone')
};
const TRACKED = ['name', 'creator', 'price', 'url', 'notes'];
TRACKED.forEach(key => form[key].addEventListener('input', () => {
  form[key].dataset.touched = '1';
  $('formError').textContent = '';
  if (key === 'name' && state.form) state.form.dupConfirmed = false;
  if (key === 'url') renderUrlActions();
}));
form.url.addEventListener('blur', () => {
  const found = extractUrl(form.url.value);
  if (found && found !== form.url.value.trim()) form.url.value = found;
  renderUrlActions();
});
// Champ vide : « Coller ». Lien valide : « Ouvrir ».
function renderUrlActions() {
  const url = normalizeUrl(form.url.value);
  $('pasteUrl').hidden = Boolean(form.url.value.trim());
  $('openUrl').hidden = !url;
  if (url) $('openUrl').href = url; else $('openUrl').removeAttribute('href');
}

function currentType() { return $('typeSwitch').querySelector('[aria-checked="true"]')?.dataset.type || 'film'; }
function currentBookCat() { return $('bookCatChips').querySelector('[aria-checked="true"]')?.dataset.cat || 'autre-livre'; }

function setType(type, { category } = {}) {
  $('typeSwitch').querySelectorAll('button').forEach(b => { b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', b.dataset.type === type); });
  const isBook = type === 'book', product = type === 'wishlist';
  $('bookCatField').hidden = !isBook;
  if (isBook) setBookCat(category || (state.form?.bookCat) || 'autre-livre');
  $('creatorField').hidden = product;
  $('priceField').hidden = !product;
  $('creatorLabel').textContent = TYPES[type].creator;
  $('urlLabel').textContent = product ? 'Lien d’achat' : 'Lien';
  $('doneLabel').textContent = TYPES[type].done;
  updateUrlHint();
  if (state.form) state.form.dupConfirmed = false;
}
function setBookCat(cat) {
  if (state.form) state.form.bookCat = cat;
  $('bookCatChips').innerHTML = BOOK_CATEGORIES.map(c => `<button type="button" class="chip" role="radio" aria-checked="${c.value === cat}" data-cat="${c.value}">${esc(c.label)}</button>`).join('');
}
$('typeSwitch').addEventListener('click', e => {
  const b = e.target.closest('[data-type]'); if (!b) return;
  if (state.form) state.form.typeTouched = true;
  setType(b.dataset.type);
});
$('bookCatChips').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  if (state.form) state.form.catTouched = true;
  setBookCat(b.dataset.cat);
});

function updateUrlHint() {
  const product = currentType() === 'wishlist';
  const domain = state.form?.analysis?.domain;
  const hint = product && domain ? `Article vu sur <b>${esc(domain)}</b>. Le lien exact ne se lit pas dans une image : copie-le depuis la page (Partager, Copier), puis colle-le ici.` : '';
  $('urlHint').innerHTML = hint;
  $('urlHint').hidden = !hint;
}

function resetFields() {
  form.el.reset();
  TRACKED.forEach(k => { delete form[k].dataset.touched; });
  $('formError').textContent = '';
  $('analysis').hidden = true;
  $('categoryHint').hidden = true;
  $('titleChipsWrap').hidden = true;
  $('titleChips').innerHTML = '';
  $('urlSuggestion').hidden = true;
  $('formScroll').scrollTop = 0;
}

/**
 * mode: 'new' | 'edit' | 'import'
 */
function openForm({ mode, item = null, type = 'film', category, entry = null }) {
  resetFields();
  state.form = { mode, id: item?.id || null, existing: item, entry, imageChanged: false, removed: false, crop: null, bookCat: category || item?.category, typeTouched: false, catTouched: false, cropTouched: false, dupConfirmed: false, analysis: null, sourceUrl: null };
  setCropping(false);

  $('formTitle').textContent = mode === 'edit' ? 'Modifier' : mode === 'import' ? 'Vérifier' : 'Ajouter';
  $('deleteButton').hidden = mode !== 'edit';
  $('skipButton').hidden = mode !== 'import';
  $('chooseCaptures').hidden = mode !== 'new';
  $('mediaSection').hidden = mode === 'new'; // l'image vient de la capture importée
  $('pasteName').hidden = mode !== 'import';
  $('queueInfo').hidden = mode !== 'import' || state.queue.length < 2;
  if (mode === 'import') $('queueInfo').textContent = `${state.queueIndex + 1} sur ${state.queue.length}`;

  const t = item?.type || type;
  setType(t, { category: item?.category || category });
  if (item) {
    form.name.value = item.name;
    form.creator.value = item.creator || '';
    form.price.value = item.price || '';
    form.url.value = item.url || '';
    form.notes.value = item.notes || '';
    form.done.checked = Boolean(item.done);
  }
  renderUrlActions();

  if (mode === 'import' && entry) {
    setMediaSource(entry.file, true);
    applyCrop(entry);
    $('analysis').hidden = false;
    if (entry.analysis) applyAnalysis(entry.analysis);
    else if (entry.error) showAnalysisError(entry.error);
    else setAnalysisStatus(entry.progress || 'Lecture du texte…', false);
  } else if (item?.image?.data) {
    setMediaSource(imageToBlob(item.image), false);
  } else setMediaSource(null);

  openSheet('itemSheet');
  // Sur iPhone, ne pas ouvrir le clavier d'office : il masquerait l'import et l'aperçu.
  if (mode === 'new' && matchMedia('(hover: hover)').matches) form.name.focus();
  else document.activeElement?.blur();
}

// --- Image de la fiche -----------------------------------------------------
function setMediaSource(blob, isNew) {
  const img = $('mediaImg');
  if (state.form?.sourceUrl) URL.revokeObjectURL(state.form.sourceUrl);
  if (state.form) { state.form.sourceUrl = null; state.form.crop = null; }
  setCropping(false);
  if (!blob) {
    img.removeAttribute('src');
    $('mediaStage').hidden = true; $('mediaActions').hidden = true; $('mediaEmpty').hidden = false;
    $('cropBox').hidden = true;
    return;
  }
  const url = URL.createObjectURL(blob);
  if (state.form) { state.form.sourceUrl = url; if (isNew) state.form.imageChanged = true; state.form.removed = false; }
  img.src = url;
  $('mediaStage').hidden = false; $('mediaActions').hidden = false; $('mediaEmpty').hidden = true;
  $('cropBox').hidden = true; $('cropReset').hidden = true;
}

// Cadrage proposé automatiquement pour une capture (modifiable, jamais imposé).
function applyCrop(entry) {
  const f = state.form;
  if (!entry.crop || !f || f.entry !== entry || f.cropTouched || f.removed) return;
  f.crop = { ...entry.crop };
  drawCrop();
}

$('imageInput').addEventListener('change', e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!(file.type || '').startsWith('image/') && !/\.(jpe?g|png|heic|heif|webp|gif)$/i.test(file.name || '')) { notify('Choisis un fichier image.', { error: true }); return; }
  if (file.size > MAX_FILE) { notify('Image trop lourde (40 Mo max).', { error: true }); return; }
  if (state.form) state.form.cropTouched = true; // nouvelle image : le cadrage de la capture ne s'applique plus
  setMediaSource(file, true);
});
$('removeImage').addEventListener('click', () => {
  setMediaSource(null);
  if (state.form) { state.form.removed = true; state.form.imageChanged = false; }
});

// --- Recadrage ---------------------------------------------------------------
const cropUi = { active: false, drag: null };
function setCropping(on) {
  cropUi.active = on;
  $('mediaStage').classList.toggle('cropping', on);
  $('cropButton').textContent = on ? 'Terminer' : 'Recadrer';
  $('cropHelp').hidden = !on;
  if (on && state.form && !state.form.crop) state.form.crop = { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };
  if (!on && state.form?.crop) {
    const c = state.form.crop;
    if (c.w > 0.985 && c.h > 0.985) state.form.crop = null;
  }
  drawCrop();
}
function drawCrop() {
  const c = state.form?.crop;
  const box = $('cropBox');
  box.hidden = !c;
  $('cropReset').hidden = !c;
  if (!c) return;
  Object.assign(box.style, { left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` });
}
$('cropButton').addEventListener('click', () => { if (state.form) state.form.cropTouched = true; setCropping(!cropUi.active); });
$('cropReset').addEventListener('click', () => { if (state.form) { state.form.crop = null; state.form.cropTouched = true; } setCropping(false); });

const stage = $('mediaStage');
const clamp01 = v => Math.min(1, Math.max(0, v));
stage.addEventListener('pointerdown', e => {
  if (!cropUi.active || !state.form) return;
  const rect = stage.getBoundingClientRect();
  const p = { x: clamp01((e.clientX - rect.left) / rect.width), y: clamp01((e.clientY - rect.top) / rect.height) };
  const handle = e.target.dataset?.handle;
  const mode = handle || (e.target === $('cropBox') ? 'move' : 'draw');
  const orig = { ...(state.form.crop || { x: 0, y: 0, w: 1, h: 1 }) };
  if (mode === 'draw') state.form.crop = { x: p.x, y: p.y, w: 0.001, h: 0.001 };
  cropUi.drag = { mode, start: p, orig, rect, id: e.pointerId };
  try { stage.setPointerCapture(e.pointerId); } catch {}
  e.preventDefault();
  drawCrop();
});
stage.addEventListener('pointermove', e => {
  const d = cropUi.drag;
  if (!d || e.pointerId !== d.id) return;
  const p = { x: clamp01((e.clientX - d.rect.left) / d.rect.width), y: clamp01((e.clientY - d.rect.top) / d.rect.height) };
  const o = d.orig, min = 0.05;
  let c;
  if (d.mode === 'draw') c = { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) };
  else if (d.mode === 'move') {
    c = { ...o, x: Math.min(1 - o.w, Math.max(0, o.x + p.x - d.start.x)), y: Math.min(1 - o.h, Math.max(0, o.y + p.y - d.start.y)) };
  } else {
    let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
    if (d.mode.includes('w')) x0 = Math.min(p.x, x1 - min);
    if (d.mode.includes('e')) x1 = Math.max(p.x, x0 + min);
    if (d.mode.includes('n')) y0 = Math.min(p.y, y1 - min);
    if (d.mode.includes('s')) y1 = Math.max(p.y, y0 + min);
    c = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  state.form.crop = c;
  drawCrop();
  e.preventDefault();
});
const endDrag = e => {
  const d = cropUi.drag;
  if (!d || e.pointerId !== d.id) return;
  cropUi.drag = null;
  const c = state.form?.crop;
  if (c && (c.w < 0.04 || c.h < 0.04)) state.form.crop = d.mode === 'draw' ? d.orig : c;
  drawCrop();
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

// --- Coller ------------------------------------------------------------------
document.querySelectorAll('[data-paste]').forEach(btn => btn.addEventListener('click', async () => {
  const input = $(btn.dataset.paste);
  let text = '';
  try { text = await navigator.clipboard.readText(); }
  catch { input.focus(); notify('Appuie longuement dans le champ, puis « Coller ».'); return; }
  text = (text || '').trim();
  if (input === form.url) {
    const url = extractUrl(text) || normalizeUrl(text);
    if (!url) { notify('Aucun lien n’a été copié.'); return; }
    input.value = url;
  } else {
    if (!text) { notify('Aucun texte n’a été copié.'); return; }
    input.value = text.split(/\n/)[0].trim().slice(0, 200);
  }
  input.dispatchEvent(new Event('input'));
}));

// --- Enregistrement ----------------------------------------------------------
form.el.addEventListener('submit', async e => {
  e.preventDefault();
  const f = state.form;
  if (!f || f.saving) return;
  const err = $('formError');
  err.textContent = '';
  const type = currentType();
  const name = form.name.value.trim().replace(/\s+/g, ' ');
  if (!name) { err.textContent = 'Il manque le titre.'; form.name.focus(); return; }
  const url = normalizeUrl(form.url.value);
  if (url === null) { err.textContent = 'Ce lien n’est pas valide (exemple : https://site.com/article).'; form.url.focus(); return; }

  // Doublon probable : prévenir une fois.
  if (!f.dupConfirmed) {
    const key = fold(name);
    const dup = state.items.find(i => i.id !== f.id && fold(i.name) === key && (i.type === 'wishlist') === (type === 'wishlist'));
    if (dup) {
      f.dupConfirmed = true;
      err.textContent = `« ${dup.name} » est déjà dans ta ${dup.type === 'wishlist' ? 'wishlist' : 'watchlist'} depuis le ${formatDate(dup.createdAt)}. Touche encore « Enregistrer » pour l’ajouter quand même.`;
      return;
    }
  }

  f.saving = true;
  $('saveButton').disabled = true;
  try {
    if (cropUi.active) setCropping(false);
    let image = f.existing?.image || null;
    if (f.removed) image = null;
    else if (f.sourceUrl && (f.imageChanged || f.crop)) {
      const img = $('mediaImg');
      if (!img.complete || !img.naturalWidth) await img.decode();
      image = await makeIllustration(img, f.crop);
    }
    const now = Date.now();
    const item = sanitizeItem({
      id: f.id || newId(), type,
      category: type === 'book' ? currentBookCat() : type,
      name, creator: form.creator.value, price: normalizePrice(form.price.value), url,
      notes: form.notes.value, done: form.done.checked,
      createdAt: f.existing?.createdAt || now, updatedAt: now
    });
    item.image = image;
    await putItem(item);
    markChanged();
    replaceItem(item);

    // Nouvelle fiche : s'assurer qu'elle est visible, sans toucher aux filtres lors d'une modification.
    if (f.mode !== 'edit') {
      prefs.space = type === 'wishlist' ? 'wishlist' : 'watchlist';
      if (prefs.type !== 'all' && prefs.type !== type) prefs.type = 'all';
      if (type === 'book' && prefs.bookCat !== item.category) prefs.bookCat = 'all';
      if (prefs.status === (item.done ? 'todo' : 'done')) prefs.status = 'all';
      clearSearch();
      savePrefs();
    }
    render();
    if (f.mode === 'import') nextInQueue(); else closeForm();
  } catch (error) {
    reportError(error, 'Enregistrement impossible.');
  } finally {
    f.saving = false;
    $('saveButton').disabled = false;
  }
});

function closeForm() {
  setCropping(false);
  if (state.form?.sourceUrl) URL.revokeObjectURL(state.form.sourceUrl);
  state.form = null;
  $('mediaImg').removeAttribute('src');
  closeSheet('itemSheet');
}

function cancelForm() {
  if (state.form?.mode === 'import') {
    const remaining = state.queue.length - state.queueIndex;
    if (remaining > 1 && !confirm(`Abandonner les ${remaining} captures restantes ?`)) return;
    endQueue();
    return;
  }
  closeForm();
}
$('cancelForm').addEventListener('click', cancelForm);
$('itemSheet').addEventListener('cancel', e => { e.preventDefault(); cancelForm(); });
$('deleteButton').addEventListener('click', () => {
  const item = state.form?.existing;
  if (!item) return;
  closeForm();
  removeItem(item);
});
$('skipButton').addEventListener('click', () => nextInQueue());

// ---------------------------------------------------------------------------
// Import de captures : file d'attente + lecture locale
// ---------------------------------------------------------------------------
function startQueue(files) {
  // Ce qui a déjà été saisi dans la fiche est conservé pour la première capture.
  const f = state.form?.mode === 'new' ? state.form : null;
  const typed = f ? TRACKED.filter(k => form[k].dataset.touched).map(k => [k, form[k].value]) : [];
  const chosen = f?.typeTouched ? { type: currentType(), category: currentBookCat(), catTouched: f.catTouched } : null;
  state.queue = files.map(file => ({ file, analysis: null, error: null, progress: '', crop: null }));
  state.queueIndex = 0;
  state.queueSpace = prefs.space;
  openCurrentCapture();
  for (const [k, value] of typed) { form[k].value = value; form[k].dataset.touched = '1'; }
  if (chosen) { state.form.typeTouched = true; state.form.catTouched = chosen.catTouched; setType(chosen.type, { category: chosen.category }); }
  renderUrlActions();
  runOcrQueue();
}

function openCurrentCapture() {
  openForm({ mode: 'import', entry: state.queue[state.queueIndex], type: state.queueSpace === 'wishlist' ? 'wishlist' : 'film' });
}

function nextInQueue() {
  state.queueIndex += 1;
  if (state.queueIndex >= state.queue.length) endQueue(); else openCurrentCapture();
}

function endQueue() {
  state.queue = []; state.queueIndex = 0;
  closeForm();
}

async function runOcrQueue() {
  if (state.ocrRunning) return;
  state.ocrRunning = true;
  const space = state.queueSpace;
  try {
    for (const entry of state.queue) {
      if (!state.queue.includes(entry)) break; // file annulée
      if (entry.analysis || entry.error) continue;
      const isCurrent = () => state.form?.entry === entry;
      try {
        const img = await loadImage(entry.file);
        entry.crop = cropFor(img);
        applyCrop(entry);
        const ocr = await readText(img, ({ status, progress }) => {
          entry.progress = status === 'recognizing text' ? `Lecture du texte… ${Math.round(progress * 100)} %` : 'Préparation de la lecture…';
          if (isCurrent()) setAnalysisStatus(entry.progress, false);
        });
        img.src = '';
        entry.analysis = analyze(ocr, { space });
        if (isCurrent()) applyAnalysis(entry.analysis);
      } catch (error) {
        console.error(error);
        entry.error = error?.message || 'Lecture impossible';
        if (isCurrent()) showAnalysisError(entry.error);
      }
    }
  } finally {
    state.ocrRunning = false;
    // Des captures ont pu être ajoutées pendant la lecture.
    if (state.queue.some(e => !e.analysis && !e.error)) runOcrQueue();
  }
}

function cropFor(img) {
  try {
    const canvas = drawToCanvas(img, null, 400);
    const crop = suggestCrop(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
    canvas.width = canvas.height = 0;
    return crop;
  } catch { return null; } // simple confort : jamais bloquant
}

function setAnalysisStatus(text, done) {
  $('analysisStatusText').textContent = text;
  $('analysis').classList.toggle('done', done);
}
function showAnalysisError(message) {
  setAnalysisStatus(`La lecture a échoué (${message}). Saisis le titre à la main.`, true);
}

function applyAnalysis(a) {
  const f = state.form;
  if (!f) return;
  f.analysis = a;
  if (!a.textFound) {
    setAnalysisStatus('Aucun texte lisible sur cette capture. Saisis le titre à la main.', true);
    updateUrlHint();
    return;
  }
  setAnalysisStatus(a.title ? 'Champs préremplis d’après le texte lu. Vérifie avant d’enregistrer.' : 'Pas de titre évident. Choisis un texte lu ci-dessous, ou saisis-le.', true);

  if (!f.typeTouched) setType(a.type, { category: a.category });
  else if (currentType() === 'book' && !f.catTouched && a.type === 'book') setBookCat(a.category);
  const type = currentType();
  $('categoryHint').textContent = a.categoryReasons.length
    ? `Proposé d’après : ${a.categoryReasons.slice(0, 3).join(', ')}.`
    : 'Aucun indice sur la capture : à vérifier.';

  if (a.title && !form.name.dataset.touched) { form.name.value = a.title; }
  if (a.creator && type !== 'wishlist' && !form.creator.dataset.touched) { form.creator.value = a.creator; }
  if (a.price && type === 'wishlist' && !form.price.dataset.touched) { form.price.value = a.price; }

  $('categoryHint').hidden = Boolean(f.typeTouched);
  renderTitleChips();
  if (a.visibleUrl && !form.url.value) {
    $('urlSuggestionText').textContent = a.visibleUrl;
    $('urlSuggestion').hidden = false;
  }
  updateUrlHint();
}

// Le titre retenu est déjà dans le champ : ne proposer que les autres textes.
function renderTitleChips() {
  const current = fold(form.name.value.trim());
  const others = (state.form?.analysis?.titleCandidates || []).filter(t => fold(t) !== current).slice(0, 5);
  $('titleChips').innerHTML = others.map(t => `<button type="button" class="chip title-chip" data-title="${esc(t)}">${esc(t)}</button>`).join('');
  $('titleChipsWrap').hidden = others.length === 0;
}
$('titleChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-title]'); if (!chip) return;
  form.name.value = chip.dataset.title;
  form.name.dataset.touched = '1';
  if (state.form) state.form.dupConfirmed = false;
  renderTitleChips();
});
$('useUrlSuggestion').addEventListener('click', () => {
  form.url.value = $('urlSuggestionText').textContent;
  form.url.dataset.touched = '1';
  $('urlSuggestion').hidden = true;
  renderUrlActions();
});

// ---------------------------------------------------------------------------
// Données : statistiques, stockage, sauvegarde, restauration
// ---------------------------------------------------------------------------
$('dataButton').addEventListener('click', openData);
function openData() {
  renderStats();
  renderStorage();
  renderBackupStatus();
  $('dataMessage').textContent = '';
  openSheet('dataSheet');
  prepareBackup().catch(error => console.warn('Préparation de la sauvegarde', error));
}

function renderStats() {
  const line = (label, items, doneWord, sub = false) => {
    const done = items.filter(i => i.done).length;
    return items.length ? `<div class="stat-line ${sub ? 'sub' : ''}"><span>${esc(label)}</span><span>${items.length}${done ? `, dont ${done} ${doneWord}${done > 1 ? 's' : ''}` : ''}</span></div>` : '';
  };
  const of = type => state.items.filter(i => i.type === type);
  const books = of('book');
  $('statsList').innerHTML = [
    line('Films', of('film'), 'vu'), line('Séries', of('series'), 'vue'), line('Livres', books, 'lu'),
    ...BOOK_CATEGORIES.map(c => line(c.label, books.filter(b => b.category === c.value), 'lu', true)),
    line('Wishlist', of('wishlist'), 'acheté')
  ].join('') || '<p class="hint">Aucune fiche pour l’instant.</p>';
}

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function renderStorage() {
  const s = await storageStatus();
  const parts = [];
  if (s.usage != null) parts.push(`${(s.usage / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo utilisés sur cet appareil.`);
  if (s.persisted === false) parts.push('Le navigateur ne garantit pas la conservation des données : exporte une sauvegarde de temps en temps.');
  if (isIOS() && !isStandalone()) parts.push('Tu es dans Safari. L’app installée sur l’écran d’accueil a son propre stockage : ajoute tes fiches depuis son icône.');
  if (isIOS() && isStandalone()) parts.push('Supprimer l’icône de l’écran d’accueil efface aussi les fiches.');
  $('storageStatus').textContent = parts.join(' ');
}

function renderBackupStatus() {
  const last = lsNumber(LS.lastBackup);
  $('backupStatus').textContent = !last ? 'Aucune sauvegarde pour l’instant. Le fichier exporté contient toutes les fiches et leurs images.'
    : `Dernière sauvegarde : ${formatDate(last)}${lsNumber(LS.lastChange) > last ? '. Des fiches ont changé depuis.' : '. Tout est sauvegardé.'}`;
}

// Un simple point sur le bouton « … », jamais de message.
function backupNeeded() {
  if (!state.items.length) return false;
  const last = lsNumber(LS.lastBackup);
  if (last) return lsNumber(LS.lastChange) > last && Date.now() - last > 14 * DAY;
  return state.items.length >= 5;
}

async function buildBackup() {
  const items = await getAllItems();
  const stamp = new Date();
  const parts = [`{"app":"etagere-personnelle","version":2,"exportedAt":${JSON.stringify(stamp.toISOString())},"count":${items.length},"items":[`];
  items.forEach((item, i) => {
    const { image, ...rest } = item;
    const record = { ...rest, image: image?.data ? { type: image.type || 'image/jpeg', data: arrayBufferToDataUrl(image.data, image.type) } : null };
    parts.push((i ? ',' : '') + JSON.stringify(record));
  });
  parts.push(']}');
  const name = `etagere-sauvegarde-${stamp.toISOString().slice(0, 10)}.json`;
  return { file: new File(parts, name, { type: 'application/json' }), count: items.length };
}

async function prepareBackup() {
  if (!state.backupFile) state.backupFile = await buildBackup();
  return state.backupFile;
}

function markBackedUp() {
  lsSet(LS.lastBackup, Date.now());
  $('dataMessage').textContent = '';
  renderBackupStatus();
  $('dataDot').hidden = true;
}

$('exportButton').addEventListener('click', async () => {
  try {
    const ready = state.backupFile;
    const backup = ready || await prepareBackup();
    if (!backup.count) { notify('La collection est vide.'); return; }
    const files = [backup.file];
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: 'Sauvegarde Étagère' });
        markBackedUp();
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError' && !ready) { notify('Le fichier est prêt : touche encore « Exporter ».'); return; }
        // sinon : téléchargement classique
      }
    }
    const url = URL.createObjectURL(backup.file);
    const a = document.createElement('a');
    a.href = url; a.download = backup.file.name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20_000);
    markBackedUp();
  } catch (error) {
    reportError(error, 'Sauvegarde impossible.');
  }
});

$('restoreInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    let data;
    try { data = JSON.parse(await file.text()); } catch { throw new Error('Ce fichier n’est pas une sauvegarde lisible.'); }
    if (data?.app !== 'etagere-personnelle' || !Array.isArray(data.items)) throw new Error('Ce fichier n’est pas une sauvegarde d’Étagère.');
    const existing = new Map((await getAllItems()).map(i => [i.id, i]));
    const changes = [];
    let added = 0, updated = 0, same = 0, invalid = 0;
    for (const raw of data.items) {
      try {
        // v2 : image = { type, data: dataURL } ; v1 (prototype) : imageBlob = dataURL
        const dataUrl = typeof raw.image?.data === 'string' ? raw.image.data : typeof raw.imageBlob === 'string' ? raw.imageBlob : null;
        const item = sanitizeItem({ ...raw, image: null });
        if (!item) { invalid += 1; continue; }
        item.image = dataUrl ? dataUrlToImage(dataUrl) : null;
        const current = existing.get(item.id);
        if (!current) { added += 1; changes.push(item); }
        else if ((current.updatedAt || 0) < item.updatedAt) { updated += 1; changes.push(item); }
        else same += 1;
      } catch { invalid += 1; }
    }
    if (changes.length) {
      await putItems(changes); // tout ou rien
      markChanged();
      state.items = (await getAllItems()).map(sanitizeStored).filter(Boolean);
      changes.forEach(c => dropImageUrl(c.id));
      render(); renderStats(); renderBackupStatus();
    }
    const parts = [];
    if (added) parts.push(plural(added, 'fiche ajoutée', 'fiches ajoutées'));
    if (updated) parts.push(plural(updated, 'fiche mise à jour', 'fiches mises à jour'));
    if (invalid) parts.push(plural(invalid, 'entrée illisible ignorée', 'entrées illisibles ignorées'));
    notify(`${parts.join(', ') || 'Tout était déjà là'}.`);
  } catch (error) {
    notify(error.message || 'Restauration impossible.', { error: true });
  }
});

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------
function sanitizeStored(raw) {
  const item = sanitizeItem(raw);
  const legacy = raw?.imageBlob || raw?.legacyBlob;
  if (item && legacy instanceof Blob && !item.image) item.legacyBlob = legacy;
  return item;
}

// Le prototype stockait l'image d'origine (Blob, parfois plusieurs Mo) : on la convertit.
async function migrateLegacy() {
  for (const item of state.items.filter(i => i.legacyBlob)) {
    try {
      let image;
      try { image = await makeIllustration(await loadImage(item.legacyBlob), null); }
      catch { image = { data: await item.legacyBlob.arrayBuffer(), type: item.legacyBlob.type || 'image/jpeg' }; }
      const { legacyBlob, ...clean } = item;
      clean.image = image;
      await putItem(clean);
      replaceItem(clean);
    } catch (error) { console.warn('Migration image', item.id, error); }
  }
  render();
}

async function init() {
  try {
    await openDatabase();
    const raw = await getAllItems();
    state.items = raw.map(sanitizeStored).filter(Boolean);
    render();
    if (state.items.some(i => i.legacyBlob)) migrateLegacy();
    requestPersistence();
  } catch (error) {
    console.error(error);
    $('emptyState').hidden = false;
    $('emptyAdd').hidden = true;
    $('emptyTitle').textContent = 'Stockage indisponible';
    $('emptyText').textContent = 'Ferme les autres onglets d’Étagère et quitte la navigation privée, puis rouvre l’app.';
  }
  registerServiceWorker();
}

// ---------------------------------------------------------------------------
// Mises à jour : vérifiées à l'ouverture et à chaque retour dans l'app. La nouvelle version
// est téléchargée en arrière-plan ; le bouton n'apparaît que lorsqu'elle est prête.
// ---------------------------------------------------------------------------
export const APP_VERSION = '2.2.0';
$('appVersion').textContent = APP_VERSION;

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' });
    const show = () => { if (reg.waiting && navigator.serviceWorker.controller) $('updateRow').hidden = false; };
    show();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', show));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    $('updateButton').addEventListener('click', () => {
      $('updateButton').disabled = true;
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      reg.waiting?.postMessage('skipWaiting');
      setTimeout(() => location.reload(), 4000); // filet de sécurité
    });
    // Moteur de lecture : mis en réserve une fois l'app affichée, pour servir hors ligne.
    const ready = await navigator.serviceWorker.ready;
    setTimeout(() => ready.active?.postMessage('cacheVendor'), 2000);
  } catch (error) { console.warn('Service worker', error); }
}

init();
