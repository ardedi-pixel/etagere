// Règles des fiches : types, validation, statuts, recherche, tri, doublons. Fonctions pures.
import { BOOK_CATEGORIES, fold, parsePrice, priceToNumber } from './recognize.js';

export const TYPES = {
  film: { label: 'Film', many: 'Films', creator: 'Réalisation', again: 'Revu' },
  series: { label: 'Série', many: 'Séries', creator: 'Création', again: 'Revue' },
  book: { label: 'Livre', many: 'Livres', creator: 'Auteur', again: 'Relu' },
  wishlist: { label: 'Article', many: 'Articles', creator: '', again: '' }
};
export const WATCH_TYPES = ['film', 'series', 'book'];
export const isProduct = item => item.type === 'wishlist';

// --- Genres et catégories : une liste de base par type, complétée par ceux que l'utilisateur crée ---
const SCREEN_GENRES = ['Action', 'Animation', 'Comédie', 'Documentaire', 'Drame', 'Fantastique', 'Horreur', 'Policier', 'Romance', 'Science-fiction', 'Thriller'];
const BASE_CATEGORIES = {
  film: SCREEN_GENRES, series: SCREEN_GENRES,
  book: BOOK_CATEGORIES.map(c => c.value),
  wishlist: ['Technologie', 'Vêtements', 'Sport', 'Maison', 'Beauté', 'Jeux', 'Autre']
};
const BOOK_LABELS = Object.fromEntries(BOOK_CATEGORIES.map(c => [c.value, c.label]));
const hasCategory = item => item.category && item.category !== item.type; // « film » = film sans genre
export const categoryName = value => (Object.hasOwn(BOOK_LABELS, value) ? BOOK_LABELS[value] : value);
export const isBaseCategory = (type, value) => BASE_CATEGORIES[type].includes(value);
export function categoriesFor(type, items, { usedOnly = false } = {}) {
  const used = new Set(items.filter(i => i.type === type && hasCategory(i)).map(i => i.category));
  const base = BASE_CATEGORIES[type].filter(c => !usedOnly || used.has(c));
  const own = [...used].filter(c => !isBaseCategory(type, c)).sort(collator.compare);
  return [...base, ...own].map(value => ({ value, label: categoryName(value) }));
}
export const kindLabel = item => `${TYPES[item.type].label}${hasCategory(item) && item.category !== 'autre-livre' ? `, ${categoryName(item.category).toLowerCase()}` : ''}`;
export const collectionsOf = items => [...new Set(items.flatMap(i => i.collections))].sort(collator.compare);

// --- Statuts et historique ---------------------------------------------------
export const STATUSES = {
  todo: { label: 'À découvrir', product: 'À acheter' },
  doing: { label: 'En cours' },
  done: { label: 'Terminé', many: 'Terminés', product: 'Acheté', productMany: 'Achetés' },
  dropped: { label: 'Abandonné', many: 'Abandonnés' }
};
export const statusesFor = product => (product ? ['todo', 'done'] : ['todo', 'doing', 'done', 'dropped']);
export const statusLabel = (status, product, many) => { const s = STATUSES[status]; return (product ? (many && s.productMany) || s.product : (many && s.many) || s.label); };
export const PRIORITIES = [{ value: 2, label: 'Urgent' }, { value: 1, label: 'Souhaité' }, { value: 0, label: 'Facultatif' }];

export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const EVENT_OF = { doing: 'start', done: 'end', dropped: 'drop' };
// Changement de statut : date notée dans l'historique. Une erreur corrigée le jour même ne laisse pas de trace.
export function withStatus(item, status, day = isoDay()) {
  if (status === item.status) return item;
  const history = [...item.history], last = history.at(-1);
  if (last && last.date === day && last.event === EVENT_OF[item.status]) history.pop();
  const event = EVENT_OF[status];
  if (event && !(event === 'start' && history.at(-1)?.event === 'start')) history.push({ date: day, event });
  const progress = { ...item.progress };
  if (status === 'done' && progress.pages) progress.page = progress.pages;
  return { ...item, status, done: status === 'done', history, progress };
}
export const lastDate = (item, event = 'end') => item.history.filter(h => h.event === event).map(h => h.date).sort().at(-1) || '';

export function progressOf(item) {
  const p = item.progress;
  if (item.type === 'series' && (p.season || p.episode)) {
    return { label: [p.season && `Saison ${p.season}`, p.episode && `épisode ${p.episode}${p.episodes ? ` sur ${p.episodes}` : ''}`].filter(Boolean).join(', '), ratio: p.episodes && p.episode ? Math.min(1, p.episode / p.episodes) : null };
  }
  if (item.type === 'book' && (p.page || p.chapter)) {
    return { label: [p.chapter && `Chapitre ${p.chapter}`, p.page && `page ${p.page}${p.pages ? ` sur ${p.pages}` : ''}`].filter(Boolean).join(', ').replace(/^p/, 'P'), ratio: p.pages && p.page ? Math.min(1, p.page / p.pages) : null };
  }
  return null;
}

// --- Liens et prix -----------------------------------------------------------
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
export function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }
export const shopOf = item => item.shop || hostOf(item.url);

export function normalizePrice(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^\d+([.,]\d{1,2})?\s*(€|eur)?$/i.test(v)) return parsePrice(/€|eur/i.test(v) ? v : `${v} €`) || v;
  return v.slice(0, 30);
}
// Montant en euros, ou null. Un prix dans une autre monnaie n'est jamais converti ni additionné.
const FOREIGN = /[$£¥₣]|\b(usd|gbp|chf|cad|jpy)\b/i;
export function euros(price) {
  const n = price && !FOREIGN.test(price) ? priceToNumber(price) : NaN;
  return Number.isFinite(n) ? n : null;
}
export const totalPrice = items => items.reduce((sum, i) => sum + (euros(i.price) ?? 0), 0);
// Nouveau prix saisi : ajouté au suivi (un seul relevé par jour).
export function withPrice(item, price, day = isoDay()) {
  const value = euros(price);
  const prices = item.prices.filter(p => p.date !== day || value === null);
  if (value !== null && prices.at(-1)?.value !== value) prices.push({ date: day, value });
  return { ...item, price, prices };
}
export const parseSpecs = text => String(text || '').split('\n').map(l => l.split(/\s*[:=]\s*(.*)/s)).filter(([k, v]) => k?.trim() && v?.trim()).map(([k, v]) => ({ k: k.trim().slice(0, 40), v: v.trim().slice(0, 80) })).slice(0, 20);
export const specsText = specs => specs.map(s => `${s.k} : ${s.v}`).join('\n');

// --- Validation : base locale et restauration. Renvoie null si inutilisable. ---
const text = (v, max) => (['string', 'number'].includes(typeof v) ? String(v).trim().slice(0, max) : '');
const list = v => (Array.isArray(v) ? v : []);
const int = (v, max) => { const n = Math.floor(Number(v)); return n > 0 ? Math.min(n, max) : 0; };
const day = v => (/^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');
// Une date dans le futur (horloge déréglée) ferait ignorer toutes les sauvegardes suivantes.
const stamp = (v, fallback) => (Number(v) > 0 ? Math.min(Number(v), Date.now()) : fallback);
export function sanitizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = text(raw.type, 20);
  if (!Object.hasOwn(TYPES, type)) return null;
  const name = text(raw.name, 200), id = text(raw.id, 100);
  if (!name || !id) return null;
  const product = type === 'wishlist';
  const createdAt = stamp(raw.createdAt, Date.now());
  const status = statusesFor(product).includes(raw.status) ? raw.status : raw.done ? 'done' : 'todo';
  const progress = {};
  if (!product) for (const k of ['season', 'episode', 'episodes', 'chapter', 'page', 'pages']) { const n = int(raw.progress?.[k], 99999); if (n) progress[k] = n; }
  return {
    id, type, name, status, done: status === 'done',
    category: text(raw.category, 40) || (type === 'book' ? 'autre-livre' : type),
    creator: product ? '' : text(raw.creator, 120),
    price: product ? text(raw.price, 30) : '',
    shop: product ? text(raw.shop, 60) : '',
    url: normalizeUrl(text(raw.url, 4000)) || '',
    notes: text(raw.notes, 4000),
    // Sans indication, un article est « souhaité » et une œuvre n'est pas prioritaire.
    priority: [0, 1, 2].includes(raw.priority) ? raw.priority : product ? 1 : 0,
    rating: int(raw.rating, 5), progress,
    collections: [...new Set(list(raw.collections).map(c => text(c, 40)).filter(Boolean))],
    history: list(raw.history).map(h => ({ date: day(h?.date), event: h?.event })).filter(h => h.date && ['start', 'end', 'drop'].includes(h.event)),
    prices: product ? list(raw.prices).map(p => ({ date: day(p?.date), value: Number(p?.value) })).filter(p => p.date && p.value > 0) : [],
    specs: product ? list(raw.specs).map(s => ({ k: text(s?.k, 40), v: text(s?.v, 80) })).filter(s => s.k && s.v) : [],
    img: Number(raw.img) || 0,
    deletedAt: stamp(raw.deletedAt, 0),
    createdAt, updatedAt: stamp(raw.updatedAt, createdAt)
  };
}

// --- Recherche, tri ----------------------------------------------------------
// Texte de recherche, calculé une seule fois par fiche (une fiche modifiée est un nouvel objet).
const haystacks = new WeakMap();
export function matchesSearch(item, query) {
  if (!haystacks.has(item)) haystacks.set(item, fold([item.name, item.creator, item.notes, TYPES[item.type].many, kindLabel(item), shopOf(item), ...item.collections].join(' ')));
  return fold(query).split(/\s+/).every(word => haystacks.get(item).includes(word));
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const byName = (a, b) => collator.compare(a.name, b.name);
const recent = (a, b) => b.createdAt - a.createdAt;
export const SORTS = {
  recent: { label: 'Ajout récent', compare: recent },
  oldest: { label: 'Ajout ancien', compare: (a, b) => a.createdAt - b.createdAt },
  priority: { label: 'Priorité', compare: (a, b) => b.priority - a.priority || recent(a, b) },
  ended: { label: 'Date de fin', product: 'Date d’achat', compare: (a, b) => collator.compare(lastDate(b), lastDate(a)) || recent(a, b) },
  rating: { label: 'Note', watch: true, compare: (a, b) => b.rating - a.rating || byName(a, b) },
  priceAsc: { label: 'Prix croissant', product: 'Prix croissant', only: true, compare: (a, b) => (euros(a.price) ?? 1e12) - (euros(b.price) ?? 1e12) || byName(a, b) },
  priceDesc: { label: 'Prix décroissant', product: 'Prix décroissant', only: true, compare: (a, b) => (euros(b.price) ?? -1) - (euros(a.price) ?? -1) || byName(a, b) },
  az: { label: 'A à Z', compare: byName },
  za: { label: 'Z à A', compare: (a, b) => byName(b, a) }
};
export const sortsFor = product => Object.entries(SORTS).filter(([, s]) => (product ? !s.watch : !s.only)).map(([value, s]) => ({ value, label: (product && s.product) || s.label }));
export const sortItems = (items, sort) => [...items].sort((SORTS[sort] || SORTS.recent).compare);

// --- Doublons ----------------------------------------------------------------
// « Le Seigneur des Anneaux », « SEIGNEUR DES ANNEAUX (Édition poche) » : même œuvre. « Dune » et « Dune 2 » : non.
const NOISE = /\b(le|la|les|l|un|une|the|a|an|edition|poche|broche|collector|version longue|vf|vostfr|blu ?ray|dvd|film|serie|roman|livre|neuf|noir|blanc)\b/g;
export const titleKey = name => fold(name).replace(/\([^)]*\)/g, ' ').replace(/&/g, ' et ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || fold(name).trim();
const numbers = key => (key.match(/\b(\d+|ii|iii|iv|vi{0,3})\b/g) || []).join();
export function similarity(a, b) {
  const x = titleKey(a), y = titleKey(b);
  if (x === y) return 1;
  if (numbers(x) !== numbers(y)) return 0;
  // Distance d'édition : tolère une ou deux lettres mal lues.
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[y.length] / Math.max(x.length, y.length);
}
export function findDuplicate(item, items) {
  const product = isProduct(item);
  return items.find(i => i.id !== item.id && isProduct(i) === product &&
    ((product && item.url && i.url === item.url) || similarity(i.name, item.name) >= .86)) || null;
}
