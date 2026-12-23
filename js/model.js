// Règles des fiches : types, validation, recherche, tri. Fonctions pures, sans affichage ni stockage.
import { BOOK_CATEGORIES, fold, parsePrice, priceToNumber } from './recognize.js';

export const TYPES = {
  film: { label: 'Film', done: 'Déjà vu', creator: 'Réalisation' },
  series: { label: 'Série', done: 'Déjà vue', creator: 'Création' },
  book: { label: 'Livre', done: 'Déjà lu', creator: 'Auteur' },
  wishlist: { label: 'Wishlist', done: 'Déjà acheté', creator: '' }
};
export const WATCH_TYPES = ['film', 'series', 'book'];
const BOOK_LABELS = Object.fromEntries(BOOK_CATEGORIES.map(c => [c.value, c.label]));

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

export function normalizePrice(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^\d+([.,]\d{1,2})?\s*(€|eur)?$/i.test(v)) return parsePrice(/€|eur/i.test(v) ? v : `${v} €`) || v;
  return v.slice(0, 30);
}

// Total en euros : un prix dans une autre monnaie n'est pas compté (aucune conversion inventée).
const FOREIGN = /[$£¥₣]|\b(usd|gbp|chf|cad|jpy)\b/i;
export function totalPrice(items) {
  return items.reduce((sum, { price }) => {
    const n = price && !FOREIGN.test(price) ? priceToNumber(price) : NaN;
    return Number.isFinite(n) ? sum + n : sum;
  }, 0);
}

// Valide et normalise une fiche (base locale, restauration). Renvoie null si inutilisable.
const text = (v, max) => (['string', 'number'].includes(typeof v) ? String(v).trim().slice(0, max) : '');
// Une date dans le futur (horloge déréglée) ferait ignorer toutes les sauvegardes suivantes.
const date = (v, fallback) => (Number(v) > 0 ? Math.min(Number(v), Date.now()) : fallback);
export function sanitizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = text(raw.type, 20);
  if (!Object.hasOwn(TYPES, type)) return null;
  const name = text(raw.name, 200), id = text(raw.id, 100);
  if (!name || !id) return null;
  const product = type === 'wishlist';
  const createdAt = date(raw.createdAt, Date.now());
  return {
    id, type, name,
    category: type !== 'book' ? type : Object.hasOwn(BOOK_LABELS, raw.category) ? raw.category : 'autre-livre',
    creator: product ? '' : text(raw.creator, 120),
    price: product ? text(raw.price, 30) : '',
    url: normalizeUrl(text(raw.url, 4000)) || '',
    notes: text(raw.notes, 1000),
    done: Boolean(raw.done),
    image: raw.image?.data instanceof ArrayBuffer ? { data: raw.image.data, type: String(raw.image.type || 'image/jpeg') } : null,
    createdAt, updatedAt: date(raw.updatedAt, createdAt)
  };
}

export function categoryLabel(item) {
  if (item.type === 'book') return `Livre · ${BOOK_LABELS[item.category] || 'Autre'}`;
  if (item.type === 'wishlist') return hostOf(item.url) || 'À acheter';
  return TYPES[item.type].label;
}

// Texte de recherche, calculé une seule fois par fiche (une fiche modifiée est un nouvel objet).
const haystacks = new WeakMap();
export function matchesSearch(item, query) {
  if (!haystacks.has(item)) haystacks.set(item, fold(`${item.name} ${item.creator} ${item.notes} ${categoryLabel(item)} ${hostOf(item.url)}`));
  return fold(query).split(/\s+/).every(word => haystacks.get(item).includes(word));
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
export function sortItems(items, sort) {
  const byName = (a, b) => collator.compare(a.name, b.name);
  const price = (i, missing) => { const n = i.price ? priceToNumber(i.price) : NaN; return Number.isFinite(n) ? n : missing; };
  const sorters = {
    recent: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    az: byName,
    za: (a, b) => byName(b, a),
    priceAsc: (a, b) => price(a, 1e12) - price(b, 1e12) || byName(a, b),
    priceDesc: (a, b) => price(b, -1) - price(a, -1) || byName(a, b)
  };
  return [...items].sort(sorters[sort] || sorters.recent);
}
