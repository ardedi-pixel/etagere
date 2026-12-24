// Recherche en ligne d'affiches et de couvertures. Désactivée tant que l'utilisateur ne l'a pas autorisée.
// Seul le texte recherché (titre, auteur ou ISBN) est envoyé ; jamais une image ni une autre donnée.
// Catalogues publics, gratuits et sans compte. Leurs adresses sont aussi les seules permises par la CSP de index.html.
import { similarity } from './model.js';

const TIMEOUT = 9000;
const q = encodeURIComponent;
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(res.status === 429 ? 'Trop de recherches à la suite. Réessaie dans une minute.' : `Le catalogue ne répond pas (${res.status}).`);
  return res.json();
}

const SCREEN = { Action: 'Action', Adventure: 'Action', Anime: 'Animation', Comedy: 'Comédie', Crime: 'Policier', Drama: 'Drame', Fantasy: 'Fantastique', Horror: 'Horreur', Romance: 'Romance', 'Science-Fiction': 'Science-fiction', Thriller: 'Thriller', Mystery: 'Thriller' };

async function series({ title }) {
  const found = await getJson(`https://api.tvmaze.com/search/shows?q=${q(title)}`);
  return found.slice(0, 8).map(({ show }) => ({
    title: show.name, detail: [show.premiered?.slice(0, 4), show.network?.name || show.webChannel?.name].filter(Boolean).join(', '), creator: '',
    category: ['Science-Fiction', ...show.genres].filter(g => show.genres.includes(g)).map(g => SCREEN[g]).find(Boolean),
    cover: show.image?.original || '', thumb: show.image?.medium || '', source: 'TVmaze'
  }));
}

async function books({ title, creator, isbn }) {
  const query = isbn ? `isbn=${isbn}` : `title=${q(title)}${creator ? `&author=${q(creator)}` : ''}`;
  const { docs = [] } = await getJson(`https://openlibrary.org/search.json?${query}&limit=8&lang=fr&fields=title,author_name,first_publish_year,cover_i`);
  if (!docs.length && creator && !isbn) return books({ title });
  return docs.map(d => ({
    title: d.title, creator: d.author_name?.[0] || '', detail: [d.author_name?.[0], d.first_publish_year].filter(Boolean).join(', '),
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : '', thumb: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : '', source: 'Open Library', exact: Boolean(isbn)
  }));
}

// Wikipédia en français pour identifier le film, en anglais pour son affiche.
async function films({ title, few }) {
  const pages = async lang => (await getJson(`https://${lang}.wikipedia.org/w/rest.php/v1/search/page?q=${q(`${title} film`)}&limit=6`)).pages
    .filter(p => /\bfilm\b/i.test(p.description || '')).slice(0, 4).map(p => ({ ...p, lang }));
  let list = await pages('fr').catch(() => []);
  if (!list.some(p => similarity(plain(p.title), title) > .6)) list = [...list, ...await pages('en')].slice(0, 5);
  if (few) list = list.map(p => [similarity(plain(p.title), title), p]).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, p]) => p);
  return Promise.all(list.map(async p => {
    let key = p.key;
    if (p.lang === 'fr') key = (await getJson(`https://fr.wikipedia.org/w/rest.php/v1/page/${q(p.key)}/links/language`).catch(() => [])).find?.(l => l.code === 'en')?.key;
    const page = key ? await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${q(key)}`).catch(() => null) : null, image = page?.originalimage;
    const by = /\bfilm d(?:e |['’])(.+?)(?:,| sorti|$)/i.exec(p.description)?.[1] || /\bfilm (?:directed )?by (.+?)(?:,|$)/i.exec(p.description)?.[1] || '';
    return { title: plain(p.title), creator: by, detail: p.description, cover: image && image.height > image.width * 1.2 ? image.source : '', thumb: page?.thumbnail?.source || '', source: 'Wikipédia' };
  }));
}
const plain = title => title.replace(/\s*\((?:[^)]*\b)?film\b[^)]*\)$/i, '');

export const canLookUp = type => ['film', 'series', 'book'].includes(type);
export const search = (type, query) => ({ film: films, series, book: books })[type](query);

// Correspondance sûre, ou rien : même titre (à une ou deux lettres mal lues près), ou ISBN.
export async function identify(type, query) {
  if (!canLookUp(type) || !(query.title || query.isbn)) return null;
  const results = await search(type, { ...query, few: true }); // peu de requêtes : un import peut compter des dizaines de captures
  const ranked = results.map(r => ({ ...r, score: r.exact ? 1 : similarity(r.title, query.title) + (query.creator && r.creator ? (similarity(r.creator, query.creator) - .5) * .2 : 0) + (r.cover ? .01 : 0) })).sort((a, b) => b.score - a.score);
  return ranked[0]?.score >= .86 ? ranked[0] : null;
}

export async function fetchCover(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), credentials: 'omit', referrerPolicy: 'no-referrer' });
  const blob = await res.blob();
  if (!res.ok || !blob.type.startsWith('image/') || blob.size < 1500) throw new Error('Image indisponible.');
  return blob;
}
