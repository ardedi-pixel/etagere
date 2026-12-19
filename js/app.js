import { openDatabase, getAllItems, putItem, putItems, deleteItem, storageStatus, requestPersistence } from './db.js';
import { loadImage, makeIllustration, imageToBlob, arrayBufferToDataUrl, dataUrlToImage } from './images.js';
import { analyze, BOOK_CATEGORIES, fold, parsePrice, priceToNumber } from './recognize.js';
import { readText, warmUp } from './ocr.js';
import { artCover, palette, illustration, enableTilt, coverflow } from './visuals.js';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------
const TYPES = {
  film: { label: 'Film', done: 'Déjà vu', creator: 'Réalisation', placeholder: 'Ex. Christopher Nolan' },
  series: { label: 'Série', done: 'Déjà vue', creator: 'Création', placeholder: 'Ex. les frères Duffer' },
  book: { label: 'Livre', done: 'Déjà lu', creator: 'Auteur·rice', placeholder: 'Ex. Ursula K. Le Guin' },
  wishlist: { label: 'Wishlist', done: 'Déjà acheté', creator: '', placeholder: '' }
};
const WATCH_TYPES = ['film', 'series', 'book'];
const BOOK_LABELS = Object.fromEntries(BOOK_CATEGORIES.map(c => [c.value, c.label]));
const SORTS = [
  { value: 'recent', label: 'Ajouts récents' },
  { value: 'oldest', label: 'Ajouts anciens' },
  { value: 'az', label: 'Titre A → Z' },
  { value: 'za', label: 'Titre Z → A' },
  { value: 'priceAsc', label: 'Prix croissant', wishlist: true },
  { value: 'priceDesc', label: 'Prix décroissant', wishlist: true }
];
const LS = {
  prefs: 'etagere.prefs',
  lastBackup: 'etagere.lastBackupAt',
  lastChange: 'etagere.lastChangeAt',
  snooze: 'etagere.backupSnoozeUntil'
};
const MAX_FILE = 40 * 1024 * 1024;
const DAY = 86_400_000;

const ICONS = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
};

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
  queueSaved: 0,
  ocrRunning: false,
  backupFile: null,
  undo: null,
  toastTimer: null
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

function relativeDays(ts) {
  const days = Math.floor((Date.now() - ts) / DAY);
  if (days <= 0) return 'aujourd’hui';
  if (days === 1) return 'hier';
  return `il y a ${days} jours`;
}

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
// Toast (message bref, avec action facultative)
// ---------------------------------------------------------------------------
function toast(message, { action, onAction, error = false, duration } = {}) {
  const el = $('toast');
  $('toastText').textContent = message;
  const btn = $('toastAction');
  btn.hidden = !action;
  btn.textContent = action || '';
  btn.onclick = action ? () => { hideToast(); onAction?.(); } : null;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(hideToast, duration || (action ? 6000 : error ? 5000 : 2600));
}
function hideToast() { $('toast').classList.remove('show'); }
function reportError(error, fallback = 'Une erreur est survenue.') {
  console.error(error);
  toast(error?.message && error.name === 'QuotaExceededError' ? error.message : `${fallback}${error?.message ? ` (${error.message})` : ''}`, { error: true });
}

// ---------------------------------------------------------------------------
// Feuilles (dialogues)
// ---------------------------------------------------------------------------
function openSheet(id) {
  const d = $(id);
  if (!d.open) d.showModal();
  document.body.classList.add('sheet-open');
}
function closeSheet(id) {
  const d = $(id);
  if (d.open) d.close();
}
document.querySelectorAll('dialog').forEach(d => {
  d.addEventListener('close', () => {
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('sheet-open');
  });
  // Toucher le fond ferme les petites feuilles (jamais la fiche en cours d'édition).
  d.addEventListener('click', e => { if (e.target === d && d.id !== 'itemSheet') d.close(); });
  d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => d.close()));
});

// ---------------------------------------------------------------------------
// Images (URL locales mises en cache)
// ---------------------------------------------------------------------------
function imageUrl(item) {
  if (!item.image?.data) return '';
  const cached = state.imageUrls.get(item.id);
  if (cached && cached.key === item.updatedAt) return cached.url;
  if (cached) URL.revokeObjectURL(cached.url);
  const url = URL.createObjectURL(imageToBlob(item.image));
  state.imageUrls.set(item.id, { key: item.updatedAt, url });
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

function visibleItems() {
  const q = fold(state.search.trim());
  const items = state.items.filter(item => {
    if (!inSpace(item)) return false;
    if (prefs.space === 'watchlist') {
      if (prefs.type !== 'all' && item.type !== prefs.type) return false;
      if (prefs.type === 'book' && prefs.bookCat !== 'all' && item.category !== prefs.bookCat) return false;
    }
    if (prefs.status === 'todo' && item.done) return false;
    if (prefs.status === 'done' && !item.done) return false;
    if (q) {
      const hay = fold(`${item.name} ${item.creator} ${item.notes} ${categoryLabel(item)} ${hostOf(item.url)}`);
      if (!q.split(/\s+/).every(word => hay.includes(word))) return false;
    }
    return true;
  });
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
  $('spaceTitle').dataset.text = $('spaceTitle').textContent;
  document.body.classList.toggle('space-wishlist', !watch);
  document.title = watch ? 'Étagère · Watchlist' : 'Étagère · Wishlist';
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.space === prefs.space;
    t.classList.toggle('active', on);
    if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });

  $('typeSegments').hidden = !watch;
  document.querySelectorAll('#typeSegments button').forEach(b => {
    const on = b.dataset.type === prefs.type;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on);
  });
  renderBookChips();

  const labels = watch ? ['À découvrir', 'Terminés', 'Tout'] : ['À acheter', 'Achetés', 'Tout'];
  document.querySelectorAll('#statusToggle button').forEach((b, i) => {
    b.textContent = labels[i];
    const on = b.dataset.status === prefs.status;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on);
    b.setAttribute('role', 'radio');
  });
  $('searchInput').placeholder = watch ? 'Rechercher un titre, un auteur…' : 'Rechercher un article, un site…';
  renderSummary();
  renderHero();
  renderGrid({ animate: true });
  renderInstallBanner();
  renderBackupBanner();
}

function renderBookChips() {
  const show = prefs.space === 'watchlist' && prefs.type === 'book';
  const row = $('bookChips');
  row.hidden = !show;
  if (!show) return;
  const books = state.items.filter(i => i.type === 'book');
  const chips = [{ value: 'all', label: 'Tous' }, ...BOOK_CATEGORIES];
  row.innerHTML = chips.map(c => {
    const n = c.value === 'all' ? books.length : books.filter(b => b.category === c.value).length;
    return `<button type="button" class="chip ${prefs.bookCat === c.value ? 'active' : ''}" data-cat="${c.value}">${esc(c.label)}${n ? ` <span aria-hidden="true">· ${n}</span>` : ''}</button>`;
  }).join('');
}

function renderSummary() {
  const el = $('summary');
  if (prefs.space === 'watchlist') {
    const all = state.items.filter(i => i.type !== 'wishlist');
    const todo = all.filter(i => !i.done).length;
    el.innerHTML = all.length ? `<b>${todo}</b> à découvrir · <b>${all.length - todo}</b> ${all.length - todo > 1 ? 'terminés' : 'terminé'}` : 'Films, séries et livres à découvrir.';
  } else {
    const all = state.items.filter(i => i.type === 'wishlist');
    const todo = all.filter(i => !i.done);
    const total = todo.reduce((s, i) => { const n = priceToNumber(i.price); return i.price && Number.isFinite(n) ? s + n : s; }, 0);
    el.innerHTML = all.length ? `<b>${todo.length}</b> ${todo.length > 1 ? 'envies' : 'envie'}${total ? ` · <b>${esc(formatMoney(total))}</b> au total` : ''} · ${all.length - todo.length} ${all.length - todo.length > 1 ? 'achetés' : 'acheté'}` : 'Les articles que tu veux acheter, avec leur lien.';
  }
}

function cardHtml(item) {
  const product = item.type === 'wishlist';
  const src = imageUrl(item);
  const sub = product ? [item.price, hostOf(item.url)].filter(Boolean).join(' · ') : item.creator;
  const doneLabel = product ? (item.done ? 'Marquer comme à acheter' : 'Marquer comme acheté') : (item.done ? 'Remettre à découvrir' : 'Marquer comme terminé');
  return `<article class="card t-${item.type} ${product ? 'product' : ''} ${item.done ? 'done' : ''}" data-id="${esc(item.id)}">
    <div class="cover-wrap">
      <button type="button" class="card-main" data-act="open" aria-label="Ouvrir ${esc(item.name)}">
        <span class="cover ${src ? '' : 'placeholder'}">${src ? `<img src="${src}" alt="" loading="lazy" decoding="async"><span class="art-shine"></span>` : artCover(item)}</span>
      </button>
      <button type="button" class="check-btn" data-act="toggle" aria-pressed="${item.done}" aria-label="${esc(doneLabel)} : ${esc(item.name)}"><span>${ICONS.check}</span></button>
      ${product && item.url ? `<a class="link-badge" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Ouvrir la page d’achat de ${esc(item.name)}"><span>${ICONS.external}</span></a>` : ''}
    </div>
    <button type="button" class="card-main card-text" data-act="open" tabindex="-1" aria-hidden="true">
      <span class="card-cat">${esc(product ? (item.done ? 'Acheté' : 'Wishlist') : categoryLabel(item))}</span>
      <span class="card-title">${esc(item.name)}</span>
      ${sub ? `<span class="card-sub" style="display:block">${esc(sub)}</span>` : ''}
    </button>
  </article>`;
}

function renderGrid({ animate = false } = {}) {
  const items = visibleItems();
  $('resultCount').textContent = plural(items.length, 'élément');
  const grid = $('grid');
  grid.innerHTML = items.map(cardHtml).join('');
  if (animate) {
    grid.classList.remove('enter');
    void grid.offsetWidth;
    grid.classList.add('enter');
    clearTimeout(renderGrid.timer);
    renderGrid.timer = setTimeout(() => grid.classList.remove('enter'), 1400);
  }
  const empty = items.length === 0;
  $('emptyState').hidden = !empty;
  $('grid').hidden = empty;
  if (empty) {
    const searching = Boolean(state.search.trim());
    const anyInSpace = state.items.some(inSpace);
    $('emptyTitle').textContent = searching ? 'Aucun résultat' : anyInSpace ? 'Rien dans ce filtre' : prefs.space === 'watchlist' ? 'Ta watchlist est vide' : 'Ta wishlist est vide';
    $('emptyText').textContent = searching ? 'Essaie un autre mot ou change de filtre.' : anyInSpace ? 'Change de catégorie ou de statut pour voir tes autres fiches.' : 'Ajoute une capture d’écran depuis ta galerie ou saisis un titre.';
    $('emptyAdd').hidden = searching || anyInSpace;
    const kind = prefs.space === 'wishlist' ? 'wishlist' : 'watchlist';
    if ($('emptyIllus').dataset.kind !== kind) { $('emptyIllus').innerHTML = illustration(kind); $('emptyIllus').dataset.kind = kind; }
  }
}

// ---------------------------------------------------------------------------
// Carrousel 3D « À la une »
// ---------------------------------------------------------------------------
const flow = coverflow($('flow'), { onCenter: el => showHeroItem(el.dataset.id) });

function heroItems() {
  return state.items
    .filter(i => inSpace(i) && !i.done)
    .filter(i => prefs.space !== 'watchlist' || prefs.type === 'all' || i.type === prefs.type)
    .filter(i => !(prefs.space === 'watchlist' && prefs.type === 'book' && prefs.bookCat !== 'all' && i.category !== prefs.bookCat))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 12);
}

function renderHero() {
  const items = heroItems();
  const show = items.length >= 3 && !state.search.trim();
  $('hero').hidden = !show;
  if (!show) { $('flow').innerHTML = ''; return; }
  const key = items.map(i => `${i.id}:${i.updatedAt}`).join('|');
  if ($('flow').dataset.key === key) return;
  $('flow').dataset.key = key;
  $('flow').innerHTML = items.map(item => {
    const src = imageUrl(item);
    return `<button type="button" class="flow-item t-${item.type}" data-id="${esc(item.id)}" aria-label="${esc(item.name)}">
      <span class="flow-cover">${src ? `<img src="${src}" alt="" decoding="async"><span class="art-shine"></span>` : artCover(item)}</span>
    </button>`;
  }).join('');
  $('flow').scrollLeft = 0;
  requestAnimationFrame(() => flow.refresh());
}

function showHeroItem(id) {
  const item = state.items.find(i => i.id === id);
  if (!item) return;
  $('heroTitle').textContent = item.name;
  $('heroCat').textContent = item.type === 'wishlist' ? [item.price, hostOf(item.url)].filter(Boolean).join(' · ') || 'Wishlist' : [categoryLabel(item), item.creator].filter(Boolean).join(' · ');
  const src = imageUrl(item);
  const amb = $('heroAmbient');
  amb.style.backgroundImage = src ? `url("${src}")` : palette(item).bg;
}

$('flow').addEventListener('click', e => {
  const el = e.target.closest('.flow-item.is-center');
  const item = el && state.items.find(i => i.id === el.dataset.id);
  if (item) openForm({ mode: 'edit', item });
});

enableTilt($('grid'), '.cover-wrap');

// ---------------------------------------------------------------------------
// Navigation, filtres, recherche, tri
// ---------------------------------------------------------------------------
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
  if (prefs.space === tab.dataset.space) { window.scrollTo({ top: 0 }); return; }
  prefs.space = tab.dataset.space;
  savePrefs(); render(); window.scrollTo({ top: 0 });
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
  renderHero();
  renderGrid();
});
$('clearSearch').addEventListener('click', () => {
  state.search = ''; $('searchInput').value = ''; $('clearSearch').hidden = true; renderHero(); renderGrid(); $('searchInput').focus();
});
$('sortButton').addEventListener('click', () => {
  const current = currentSort();
  $('sortOptions').innerHTML = SORTS.filter(s => !s.wishlist || prefs.space === 'wishlist')
    .map(s => `<button type="button" class="option" role="radio" aria-checked="${s.value === current}" data-sort="${s.value}">${esc(s.label)}</button>`).join('');
  openSheet('sortSheet');
});
$('sortOptions').addEventListener('click', e => {
  const b = e.target.closest('[data-sort]'); if (!b) return;
  prefs.sort = b.dataset.sort; savePrefs(); closeSheet('sortSheet'); renderGrid();
});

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

async function toggleDone(item) {
  const updated = { ...item, done: !item.done, updatedAt: Date.now() };
  try {
    await putItem(updated);
    markChanged();
    replaceItem(updated);
    render();
    const watch = item.type !== 'wishlist';
    toast(updated.done ? (watch ? 'Marqué comme terminé.' : 'Marqué comme acheté.') : (watch ? 'Remis à découvrir.' : 'Remis dans la wishlist.'), {
      action: 'Annuler', onAction: () => toggleDone(updated)
    });
  } catch (error) { reportError(error, 'Modification non enregistrée.'); }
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
    toast(`« ${item.name.slice(0, 40)} » supprimé.`, {
      action: 'Annuler',
      onAction: async () => {
        try { await putItem(item); markChanged(); replaceItem(item); render(); toast('Fiche restaurée.'); }
        catch (error) { reportError(error, 'Restauration impossible.'); }
      }
    });
  } catch (error) { reportError(error, 'Suppression impossible.'); }
}

// ---------------------------------------------------------------------------
// Ajout : choix du mode
// ---------------------------------------------------------------------------
function startAdd() {
  $('addSpaceName').textContent = prefs.space === 'watchlist' ? 'watchlist' : 'wishlist';
  openSheet('addSheet');
}
$('addButton').addEventListener('click', startAdd);
$('emptyAdd').addEventListener('click', startAdd);
$('chooseManual').addEventListener('click', () => {
  closeSheet('addSheet');
  const type = prefs.space === 'wishlist' ? 'wishlist' : (WATCH_TYPES.includes(prefs.type) ? prefs.type : 'film');
  openForm({ mode: 'new', type, category: prefs.type === 'book' && prefs.bookCat !== 'all' ? prefs.bookCat : undefined });
});
$('chooseCaptures').addEventListener('click', () => {
  closeSheet('addSheet');
  warmUp();
  $('captureInput').click();
});
$('captureInput').addEventListener('change', e => {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  const images = files.filter(f => (f.type || '').startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name || ''));
  const tooBig = images.filter(f => f.size > MAX_FILE);
  const usable = images.filter(f => f.size <= MAX_FILE);
  if (files.length && !usable.length) { toast(tooBig.length ? 'Image trop lourde (40 Mo max).' : 'Choisis des fichiers image.', { error: true }); return; }
  if (!usable.length) return;
  if (tooBig.length) toast(`${plural(tooBig.length, 'image ignorée')} (trop lourde).`);
  startQueue(usable);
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
  form[key].classList.remove('suggested');
  if (key === 'name') { state.form && (state.form.dupConfirmed = false); markUsedChip(); }
}));
form.url.addEventListener('blur', () => {
  const found = extractUrl(form.url.value);
  if (found && found !== form.url.value.trim()) form.url.value = found;
});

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
  form.creator.placeholder = `Facultatif — ${TYPES[type].placeholder.replace(/^Ex\. /, 'ex. ')}`;
  $('urlLabel').textContent = product ? 'Lien direct vers la page d’achat' : 'Lien';
  form.url.placeholder = product ? 'Colle le lien de l’article' : 'Facultatif — bande-annonce, fiche…';
  $('doneLabel').textContent = TYPES[type].done;
  form.name.placeholder = product ? 'Ex. Casque Sony WH-1000XM5' : isBook ? 'Ex. La Main gauche de la nuit' : type === 'series' ? 'Ex. The Bear' : 'Ex. Interstellar';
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
  let hint = '';
  if (product && domain) hint = `Site repéré sur la capture : <b>${esc(domain)}</b>. Le lien exact n’est pas lisible dans une image : copie-le depuis la page de l’article (Partager → Copier), puis « Coller ».`;
  else if (product) hint = 'Pour retrouver l’article : sur sa page, Partager → Copier, puis « Coller » ici. Aucun lien n’est deviné.';
  $('urlHint').innerHTML = hint;
  $('urlHint').hidden = !hint;
}

function resetFields() {
  form.el.reset();
  TRACKED.forEach(k => { delete form[k].dataset.touched; form[k].classList.remove('suggested'); });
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
  state.form = { mode, id: item?.id || null, existing: item, entry, imageChanged: false, removed: false, crop: null, bookCat: category || item?.category, typeTouched: false, catTouched: false, dupConfirmed: false, analysis: null, sourceUrl: null };
  setCropping(false);

  $('formTitle').textContent = mode === 'edit' ? 'Modifier' : mode === 'import' ? 'Vérifier la capture' : 'Nouvel ajout';
  $('deleteButton').hidden = mode !== 'edit';
  $('skipButton').hidden = mode !== 'import';
  $('queueInfo').hidden = mode !== 'import';
  if (mode === 'import') {
    const n = state.queue.length;
    $('queueInfo').textContent = n > 1 ? `Capture ${state.queueIndex + 1} sur ${n}` : 'Capture 1 sur 1';
    $('saveButton').textContent = state.queueIndex < n - 1 ? 'Enregistrer · suivante' : 'Enregistrer';
  } else $('saveButton').textContent = 'Enregistrer';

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

  if (mode === 'import' && entry) {
    setMediaSource(entry.file, true);
    $('analysis').hidden = false;
    if (entry.analysis) applyAnalysis(entry.analysis);
    else if (entry.error) showAnalysisError(entry.error);
    else setAnalysisStatus(entry.progress || 'En attente de lecture…', false);
  } else if (item?.image?.data) {
    setMediaSource(imageToBlob(item.image), false);
  } else setMediaSource(null);

  openSheet('itemSheet');
  if (mode === 'new') setTimeout(() => form.name.focus({ preventScroll: true }), 60);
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

$('imageInput').addEventListener('change', e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!(file.type || '').startsWith('image/') && !/\.(jpe?g|png|heic|heif|webp|gif)$/i.test(file.name || '')) { toast('Choisis un fichier image.', { error: true }); return; }
  if (file.size > MAX_FILE) { toast('Image trop lourde (40 Mo max).', { error: true }); return; }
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
  $('cropButton').classList.toggle('active', on);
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
$('cropButton').addEventListener('click', () => setCropping(!cropUi.active));
$('cropReset').addEventListener('click', () => { if (state.form) state.form.crop = null; setCropping(false); });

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
  catch { input.focus(); toast('Appuie longuement dans le champ, puis « Coller ».'); return; }
  text = (text || '').trim();
  if (input === form.url) {
    const url = extractUrl(text) || normalizeUrl(text);
    if (!url) { toast('Le presse-papiers ne contient pas de lien.'); return; }
    input.value = url;
  } else {
    if (!text) { toast('Le presse-papiers est vide.'); return; }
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
  if (!name) { err.textContent = 'Ajoute un titre avant d’enregistrer.'; form.name.focus(); return; }
  const url = normalizeUrl(form.url.value);
  if (url === null) { err.textContent = 'Ce lien n’est pas valide. Il doit ressembler à https://exemple.com/article.'; form.url.focus(); return; }

  // Doublon probable : prévenir une fois.
  if (!f.dupConfirmed) {
    const key = fold(name);
    const dup = state.items.find(i => i.id !== f.id && fold(i.name) === key && (i.type === 'wishlist') === (type === 'wishlist'));
    if (dup) {
      f.dupConfirmed = true;
      err.textContent = `« ${dup.name} » est déjà dans ta ${dup.type === 'wishlist' ? 'wishlist' : 'watchlist'} (ajouté le ${formatDate(dup.createdAt)}). Touche à nouveau « Enregistrer » pour l’ajouter quand même${f.mode === 'import' ? ', ou « Ignorer »' : ''}.`;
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
    dropImageUrl(item.id);

    // Montrer la fiche là où elle a été rangée.
    const space = type === 'wishlist' ? 'wishlist' : 'watchlist';
    if (prefs.space !== space) prefs.space = space;
    if (space === 'watchlist' && prefs.type !== 'all' && prefs.type !== type) prefs.type = 'all';
    if (item.done && prefs.status === 'todo') prefs.status = 'all';
    if (!item.done && prefs.status === 'done') prefs.status = 'all';
    savePrefs();
    render();

    if (f.mode === 'import') { state.queueSaved += 1; nextInQueue(); }
    else { closeForm(); toast(f.mode === 'edit' ? 'Modification enregistrée.' : 'Ajouté.'); }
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
    if (remaining > 1 && !confirm(`Abandonner les ${remaining} captures restantes ? Les fiches déjà enregistrées sont conservées.`)) return;
    endQueue(true);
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
  state.queue = files.map(file => ({ file, analysis: null, error: null, progress: '' }));
  state.queueIndex = 0;
  state.queueSaved = 0;
  openForm({ mode: 'import', entry: state.queue[0], type: prefs.space === 'wishlist' ? 'wishlist' : 'film' });
  runOcrQueue();
}

function nextInQueue() {
  state.queueIndex += 1;
  if (state.queueIndex >= state.queue.length) { endQueue(false); return; }
  const entry = state.queue[state.queueIndex];
  openForm({ mode: 'import', entry, type: prefs.space === 'wishlist' ? 'wishlist' : 'film' });
}

function endQueue(cancelled) {
  const saved = state.queueSaved;
  state.queue = []; state.queueIndex = 0; state.queueSaved = 0;
  closeForm();
  if (saved) toast(`${plural(saved, 'fiche ajoutée', 'fiches ajoutées')}.`);
  else if (!cancelled) toast('Aucune fiche ajoutée.');
}

async function runOcrQueue() {
  if (state.ocrRunning) return;
  state.ocrRunning = true;
  const space = prefs.space;
  try {
    for (const entry of state.queue) {
      if (!state.queue.includes(entry)) break; // file annulée
      if (entry.analysis || entry.error) continue;
      const isCurrent = () => state.form?.entry === entry;
      try {
        const img = await loadImage(entry.file);
        const ocr = await readText(img, ({ status, progress }) => {
          entry.progress = status === 'recognizing text' ? `Lecture du texte… ${Math.round(progress * 100)} %` : 'Préparation de la lecture (sur l’appareil)…';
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

function setAnalysisStatus(text, done) {
  $('analysisStatusText').textContent = text;
  $('analysis').classList.toggle('done', done);
}
function showAnalysisError(message) {
  setAnalysisStatus(`La lecture du texte a échoué (${message}). Saisis le titre à la main.`, true);
}

function applyAnalysis(a) {
  const f = state.form;
  if (!f) return;
  f.analysis = a;
  if (!a.textFound) {
    setAnalysisStatus('Aucun texte lisible sur cette capture. Saisis le titre, ou copie-le avec Texte en direct (appui long dans Photos) puis « Coller ».', true);
    updateUrlHint();
    return;
  }
  setAnalysisStatus(a.title ? 'Texte lu sur l’appareil. Vérifie les propositions.' : 'Du texte a été lu, mais aucun titre évident. Choisis-en un ci-dessous ou saisis-le.', true);

  if (!f.typeTouched) setType(a.type, { category: a.category });
  else if (currentType() === 'book' && !f.catTouched && a.type === 'book') setBookCat(a.category);
  const type = currentType();
  const label = a.type === 'book' ? `Livre · ${BOOK_LABELS[a.category]}` : TYPES[a.type].label;
  $('categoryHint').innerHTML = a.categoryReasons.length
    ? `Classement proposé : <b>${esc(label)}</b> (indices : ${esc(a.categoryReasons.slice(0, 4).join(', '))} — confiance ${esc(a.confidence)}).`
    : `Aucun indice clair de catégorie : <b>${esc(label)}</b> par défaut. Vérifie le classement.`;

  if (a.title && !form.name.dataset.touched) { form.name.value = a.title; form.name.classList.add('suggested'); }
  if (a.creator && type !== 'wishlist' && !form.creator.dataset.touched) { form.creator.value = a.creator; form.creator.classList.add('suggested'); }
  if (a.price && type === 'wishlist' && !form.price.dataset.touched) { form.price.value = a.price; form.price.classList.add('suggested'); }

  $('categoryHint').hidden = false;
  // Le titre retenu est déjà dans le champ : ne proposer que les autres textes.
  const others = a.titleCandidates.filter(t => fold(t) !== fold(form.name.value.trim())).slice(0, 6);
  $('titleChips').innerHTML = others.map(t => `<button type="button" class="chip title-chip" data-title="${esc(t)}">${esc(t)}</button>`).join('');
  $('titleChipsWrap').hidden = others.length === 0;
  markUsedChip();
  if (a.visibleUrl && !form.url.value) {
    $('urlSuggestionText').textContent = a.visibleUrl;
    $('urlSuggestion').hidden = false;
  }
  updateUrlHint();
}

function markUsedChip() {
  const v = fold(form.name.value.trim());
  $('titleChips').querySelectorAll('.title-chip').forEach(c => c.classList.toggle('used', fold(c.dataset.title) === v));
}
$('titleChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-title]'); if (!chip) return;
  form.name.value = chip.dataset.title;
  form.name.dataset.touched = '1';
  form.name.classList.remove('suggested');
  if (state.form) state.form.dupConfirmed = false;
  markUsedChip();
});
$('useUrlSuggestion').addEventListener('click', () => {
  form.url.value = $('urlSuggestionText').textContent;
  form.url.dataset.touched = '1';
  $('urlSuggestion').hidden = true;
  form.url.focus();
});

// ---------------------------------------------------------------------------
// Données : statistiques, stockage, sauvegarde, restauration
// ---------------------------------------------------------------------------
$('dataButton').addEventListener('click', openData);
$('backupNow').addEventListener('click', openData);
$('backupLater').addEventListener('click', () => { lsSet(LS.snooze, Date.now() + 3 * DAY); renderBackupBanner(); });

function openData() {
  renderStats();
  renderStorage();
  renderBackupStatus();
  openSheet('dataSheet');
  prepareBackup().catch(error => console.warn('Préparation de la sauvegarde', error));
}

function renderStats() {
  const items = state.items;
  const watch = items.filter(i => i.type !== 'wishlist');
  const wish = items.filter(i => i.type === 'wishlist');
  const done = watch.filter(i => i.done).length;
  $('statsGrid').innerHTML = [
    [watch.length - done, 'à découvrir'], [done, done > 1 ? 'terminés' : 'terminé'], [wish.filter(i => !i.done).length, 'en wishlist']
  ].map(([n, l]) => `<div class="stat"><strong>${n}</strong><span>${esc(l)}</span></div>`).join('');
  const line = (label, list, sub = false) => {
    const d = list.filter(i => i.done).length;
    return `<div class="stat-line ${sub ? 'sub' : ''}"><span>${esc(label)}</span><span>${list.length} · ${d} ${d > 1 ? 'terminés' : 'terminé'}</span></div>`;
  };
  const books = watch.filter(i => i.type === 'book');
  const total = wish.filter(i => !i.done).reduce((s, i) => { const n = priceToNumber(i.price); return i.price && Number.isFinite(n) ? s + n : s; }, 0);
  $('statsList').innerHTML = [
    line('Films', watch.filter(i => i.type === 'film')),
    line('Séries', watch.filter(i => i.type === 'series')),
    line('Livres', books),
    ...BOOK_CATEGORIES.map(c => books.some(b => b.category === c.value) ? line(c.label, books.filter(b => b.category === c.value), true) : '').filter(Boolean),
    `<div class="stat-line"><span>Wishlist</span><span>${wish.length} · ${wish.filter(i => i.done).length} acheté(s)${total ? ` · ${esc(formatMoney(total))} à acheter` : ''}</span></div>`
  ].join('');
}

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function renderStorage() {
  const s = await storageStatus();
  const parts = [];
  if (s.usage != null) parts.push(`Espace utilisé : <b>${(s.usage / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo</b>.`);
  if (s.persisted === true) parts.push('Stockage persistant <b>accordé</b> : le navigateur ne doit pas effacer tes données de lui-même.');
  else if (s.persisted === false) parts.push('Stockage persistant <b>non garanti</b> par le navigateur : exporte une sauvegarde de temps en temps.');
  if (isIOS() && !isStandalone()) parts.push('Tu utilises Étagère dans Safari. Sur iPhone, l’app installée sur l’écran d’accueil a <b>son propre stockage, séparé de Safari</b> : installe-la (Partager → Sur l’écran d’accueil) et utilise-la depuis son icône.');
  if (isIOS()) parts.push('Supprimer l’icône de l’écran d’accueil efface aussi ses données : exporte une sauvegarde avant.');
  $('storageStatus').innerHTML = parts.join(' ');
}

function renderBackupStatus() {
  const last = lsNumber(LS.lastBackup);
  const changed = lsNumber(LS.lastChange);
  $('backupStatus').innerHTML = last
    ? `Dernière sauvegarde : <b>${esc(formatDate(last))}</b> (${esc(relativeDays(last))})${changed > last ? ', des modifications ont eu lieu depuis.' : ', rien n’a changé depuis.'}`
    : 'Aucune sauvegarde pour l’instant. Exporte ta collection pour pouvoir la restaurer en cas de problème ou sur un autre appareil.';
}

function backupNeeded() {
  if (!state.items.length) return null;
  const last = lsNumber(LS.lastBackup), changed = lsNumber(LS.lastChange);
  if (last && changed <= last) return null;
  if (!last) {
    const oldest = Math.min(...state.items.map(i => i.createdAt));
    return state.items.length >= 5 || Date.now() - oldest > 3 * DAY ? 'Tu n’as encore jamais sauvegardé ta collection.' : null;
  }
  return Date.now() - last > 7 * DAY ? `Dernière sauvegarde ${relativeDays(last)}.` : null;
}

function renderInstallBanner() {
  let dismissed = false;
  try { dismissed = localStorage.getItem('etagere.installDismissed') === '1'; } catch {}
  $('installBanner').hidden = !(isIOS() && !isStandalone()) || dismissed;
}
$('installOk').addEventListener('click', () => { lsSet('etagere.installDismissed', '1'); renderInstallBanner(); renderBackupBanner(); });

function renderBackupBanner() {
  const reason = backupNeeded();
  $('dataDot').hidden = !reason;
  const snoozed = lsNumber(LS.snooze) > Date.now();
  $('backupBanner').hidden = !reason || snoozed || !$('installBanner').hidden;
  if (reason) $('backupBannerText').textContent = `${reason} Une sauvegarde te protège en cas de perte.`;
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
  lsSet(LS.snooze, 0);
  renderBackupStatus();
  renderBackupBanner();
}

$('exportButton').addEventListener('click', async () => {
  const btn = $('exportButton');
  try {
    const ready = state.backupFile;
    const backup = ready || await prepareBackup();
    if (!backup.count) { toast('La collection est vide : rien à sauvegarder.'); return; }
    const files = [backup.file];
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: 'Sauvegarde Étagère' });
        markBackedUp();
        toast(`Sauvegarde de ${plural(backup.count, 'fiche')} prête.`);
        return;
      } catch (error) {
        if (error.name === 'AbortError') { toast('Sauvegarde annulée.'); return; }
        if (error.name === 'NotAllowedError' && !ready) { toast('Fichier prêt : touche à nouveau « Exporter ».'); return; }
        // sinon : téléchargement classique
      }
    }
    const url = URL.createObjectURL(backup.file);
    const a = document.createElement('a');
    a.href = url; a.download = backup.file.name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20_000);
    markBackedUp();
    toast(`Sauvegarde de ${plural(backup.count, 'fiche')} téléchargée.`);
  } catch (error) {
    reportError(error, 'Sauvegarde impossible.');
  } finally { btn.disabled = false; }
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
    const parts = [`${added} ajoutée(s)`, `${updated} mise(s) à jour`, `${same} déjà à jour`];
    if (invalid) parts.push(`${invalid} ignorée(s)`);
    toast(`Restauration : ${parts.join(', ')}.`, { duration: 6000 });
  } catch (error) {
    toast(error.message || 'Restauration impossible.', { error: true });
  }
});

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------
function sanitizeStored(raw) {
  const item = sanitizeItem(raw);
  if (item && raw.imageBlob instanceof Blob && !item.image) item.legacyBlob = raw.imageBlob;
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
    $('summary').innerHTML = '<span style="color:var(--danger)">Le stockage local est indisponible (navigation privée ?). Rien ne pourra être enregistré.</span>';
  }
  registerServiceWorker();
}

// ---------------------------------------------------------------------------
// Mises à jour : vérifiées à l'ouverture, au retour dans l'app et toutes les 30 min.
// ---------------------------------------------------------------------------
export const APP_VERSION = '2.1.0';
$('appVersion').textContent = APP_VERSION;
let swRegistration = null;
let updateShown = false;

function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function checkForUpdate() {
  if (updateShown || !/^https?:$/.test(location.protocol) || !navigator.onLine) return;
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { v } = await res.json();
    if (v && newer(v, APP_VERSION)) {
      updateShown = true;
      $('updateBanner').hidden = false;
      swRegistration?.update().catch(() => {});
    }
  } catch {}
}

$('updateButton').addEventListener('click', async () => {
  if (state.form && !confirm('Une fiche est en cours de saisie. Mettre à jour quand même ? (ce qui n’est pas enregistré sera perdu)')) return;
  $('updateButton').disabled = true;
  $('updateButton').textContent = 'Mise à jour…';
  try { await Promise.race([swRegistration?.update(), new Promise(r => setTimeout(r, 3000))]); } catch {}
  location.reload();
});

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' })
    .then(reg => { swRegistration = reg; })
    .catch(error => console.warn('Service worker', error));
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
window.addEventListener('online', checkForUpdate);
setInterval(checkForUpdate, 30 * 60 * 1000);
setTimeout(checkForUpdate, 1500);

init();
