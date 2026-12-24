// Choix d'une affiche ou d'une couverture dans les catalogues en ligne. Rien n'est envoyé avant l'accord.
import { prefs, savePrefs } from './store.js';
import { search, fetchCover } from './lookup.js';
import { $, esc, actions, openSheet, closeSheet, sheetHead } from './ui.js';

let query, choose, results = [], urls = [], run = 0;
const SOURCES = { film: 'Wikipédia', series: 'TVmaze', book: 'Open Library' };

export function openCoverSearch(q, onChoose) {
  query = q; choose = onChoose;
  if (prefs.online) { find(); return; }
  openSheet('coverSheet', `${sheetHead('Chercher une affiche')}<div class="sheet-scroll"><p>L’app va demander à ${SOURCES[q.type]} les affiches de « ${esc(q.title)} ».</p><p class="hint">Seuls le titre et l’auteur sont envoyés. Tes images et ta collection restent sur l’appareil. Ce choix se change dans les réglages.</p><button type="button" class="primary-btn wide" data-act="allowOnline">Autoriser la recherche en ligne</button></div>`);
}
actions.allowOnline = () => { prefs.online = true; savePrefs(); find(); };

const page = body => openSheet('coverSheet', `${sheetHead('Choisir une affiche')}<div class="sheet-scroll"><p class="form-error" role="alert"></p>${body}</div>`);
async function find() {
  const mine = ++run;
  release();
  page('<p class="analysis-status"><span class="spinner" aria-hidden="true"></span>Recherche…</p>');
  try {
    if (!navigator.onLine) throw new Error('Pas de connexion internet.');
    results = (await search(query.type, query)).filter(r => r.cover);
    if (mine !== run || !$('coverSheet').open) return;
    if (!results.length) { page(`<p class="hint center">${SOURCES[query.type]} n’a pas d’affiche pour « ${esc(query.title)} ». Essaie avec le titre original, ou choisis une image de ta photothèque.</p>`); return; }
    page(`<div class="cover-grid">${results.map((r, i) => `<button type="button" data-act="useCover" data-i="${i}"><span class="cover"></span><strong>${esc(r.title)}</strong><small>${esc(r.detail || '')}</small></button>`).join('')}</div><p class="hint center">Source : ${SOURCES[query.type]}</p>`);
    await Promise.all(results.map(async (r, i) => {
      const blob = await fetchCover(r.thumb || r.cover).catch(() => null), box = $('coverSheet').querySelector(`[data-i="${i}"]`);
      if (mine !== run || !box) return;
      if (!blob) { box.remove(); return; }
      const url = URL.createObjectURL(blob);
      urls.push(url);
      box.querySelector('.cover').innerHTML = `<img src="${url}" alt="">`;
    }));
  } catch (error) { if (mine === run) page(`<p class="hint center">${esc(friendly(error))}</p>`); }
}
const friendly = e => (e.name === 'TimeoutError' ? 'Le catalogue met trop de temps à répondre. Réessaie plus tard.' : e.name === 'TypeError' ? 'Le catalogue est injoignable pour l’instant. Vérifie ta connexion, ou réessaie dans une minute.' : e.message);
actions.useCover = async el => {
  const match = results[el.dataset.i];
  el.classList.add('busy');
  try { const blob = await fetchCover(match.cover); closeSheet('coverSheet'); choose(blob, match); }
  catch (error) { el.classList.remove('busy'); $('coverSheet').querySelector('[role="alert"]').textContent = friendly(error); }
};
function release() { urls.forEach(URL.revokeObjectURL); urls = []; }
$('coverSheet').addEventListener('close', () => { run += 1; release(); });
