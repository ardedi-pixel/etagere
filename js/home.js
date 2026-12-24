// Accueil : sections choisies et ordonnées par l'utilisateur. Une section sans contenu ne s'affiche pas.
import { items, prefs, savePrefs, byId, save, HOME_SECTIONS } from './store.js';
import { TYPES, WATCH_TYPES, isProduct, sortItems, totalPrice, progressOf, collectionsOf, withStatus } from './model.js';
import { $, esc, icon, plural, money, coverHtml, ribbon, actions, openSheet, sheetHead, setHtml, reportError } from './ui.js';

const context = {};
export const connect = fns => Object.assign(context, fns);
let randomType = 'all';

// La tablette : les couvertures y sont posées à leurs vraies proportions.
const shelf = list => `<div class="shelf scroll-x">${list.slice(0, 14).map(i => `<button type="button" class="book" data-act="openHome" data-id="${esc(i.id)}" aria-label="${esc(i.name)}"><span class="cover-wrap">${coverHtml(i)}${ribbon(i)}</span></button>`).join('')}</div>`;
const section = (title, body, link = '') => `<section class="home-section"><div class="section-head"><h2>${title}</h2>${link}</div>${body}</section>`;
const more = (label, act, value) => `<button type="button" class="more-link" data-act="${act}" data-value="${value}">${label}${icon('right')}</button>`;

const SECTIONS = {
  doing(all) {
    const list = all.filter(i => i.status === 'doing').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
    if (!list.length) return '';
    return section('En cours', `<div class="doing">${list.map(i => {
      const p = progressOf(i), step = i.type === 'series' ? 'Épisode suivant' : i.type === 'film' ? 'Terminé' : 'Noter ma page';
      return `<article class="doing-row" data-id="${esc(i.id)}"><button type="button" class="card-main" data-act="openHome" data-id="${esc(i.id)}">${coverHtml(i)}<span class="card-text"><span class="card-title">${esc(i.name)}</span><span class="card-sub">${esc(p?.label || i.creator || TYPES[i.type].label)}</span>${p?.ratio == null ? '' : `<span class="bar"><i style="width:${Math.round(p.ratio * 100)}%"></i></span>`}</span></button>
        <button type="button" class="step-btn" data-act="nextStep" data-id="${esc(i.id)}">${step}</button></article>`;
    }).join('')}</div>`);
  },
  next(all) {
    const list = sortItems(all.filter(i => !isProduct(i) && i.status === 'todo'), 'priority');
    return list.length ? section('À découvrir', shelf(list), more(plural(list.length, 'titre'), 'goStatus', 'todo')) : '';
  },
  random(all) {
    const types = WATCH_TYPES.filter(t => all.some(i => i.type === t && i.status === 'todo'));
    if (all.filter(i => !isProduct(i) && i.status === 'todo').length < 3) return '';
    if (!types.includes(randomType)) randomType = 'all';
    return section('Au hasard', `<div class="random"><div class="chips scroll-x">${['all', ...types].map(t => `<button type="button" class="chip" data-act="randomType" data-value="${t}" aria-pressed="${t === randomType}">${t === 'all' ? 'Peu importe' : TYPES[t].label}</button>`).join('')}</div><button type="button" class="secondary-btn" data-act="pickRandom">${icon('dice')}Choisir pour moi</button></div>`);
  },
  wishlist(all) {
    const list = sortItems(all.filter(i => isProduct(i) && !i.done), 'priority'), total = totalPrice(list);
    return list.length ? section('Wishlist', shelf(list), more(total ? money(total) : plural(list.length, 'article'), 'go', 'wishlist')) : '';
  },
  recent(all) {
    const list = sortItems(all, 'recent').slice(0, 14);
    return list.length > 2 ? section('Ajouts récents', shelf(list)) : '';
  },
  collections(all) {
    const names = collectionsOf(all);
    return names.length ? section('Collections', `<div class="collections">${names.map(n => { const list = all.filter(i => i.collections.includes(n)); return `<button type="button" class="collection" data-act="goCollection" data-value="${esc(n)}"><span class="stack">${sortItems(list, 'recent').slice(0, 3).map(coverHtml).join('')}</span><strong>${esc(n)}</strong><small>${plural(list.length, 'fiche')}</small></button>`; }).join('')}</div>`) : '';
  },
  year(all) {
    const year = String(new Date().getFullYear()), done = t => all.filter(i => i.type === t && i.history.some(h => h.event === 'end' && h.date.startsWith(year))).length;
    const line = t => `<div><strong>${done(t)}</strong><span>${TYPES[t].many.toLowerCase()}</span></div>`;
    const ever = all.filter(i => !isProduct(i) && i.done).length;
    return ever ? section(`Terminés en ${year}`, `<button type="button" class="year" data-act="openJournal">${WATCH_TYPES.map(line).join('')}</button><p class="hint">${plural(ever, 'œuvre terminée', 'œuvres terminées')} au total</p>`, more('Journal', 'openJournal', '')) : '';
  }
};

export function renderHome() {
  const all = items();
  if (!all.length) {
    setHtml($('screen'), `<div class="empty"><div class="empty-shelf" aria-hidden="true"><i></i><i></i><i></i></div><h2>Ton étagère est prête</h2><p>Range ici les films, séries et livres à découvrir, et les articles que tu veux acheter.</p><button type="button" class="primary-btn" data-act="add">Ajouter une première fiche</button>${context.installHint()}</div>`);
    return;
  }
  const html = prefs.home.order.filter(k => !prefs.home.hidden.includes(k)).map(k => SECTIONS[k](all)).join('');
  setHtml($('screen'), `${html || '<p class="hint center">Toutes les sections sont masquées.</p>'}<button type="button" class="quiet-btn" data-act="customizeHome">Personnaliser l’accueil</button>`);
}

actions.openHome = el => context.open(el.dataset.id);
actions.goStatus = el => { prefs.watchlist.status = el.dataset.value; prefs.watchlist.type = 'all'; context.go('watchlist'); };
actions.goCollection = el => context.collection(el.dataset.value);
actions.randomType = el => { randomType = el.dataset.value; el.parentElement.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === el)); };
let lastPick;
actions.pickRandom = () => {
  const pool = items().filter(i => !isProduct(i) && i.status === 'todo' && (randomType === 'all' || i.type === randomType));
  const others = pool.filter(i => i.id !== lastPick), from = others.length ? others : pool; // jamais deux fois de suite la même
  lastPick = from[crypto.getRandomValues(new Uint32Array(1))[0] % from.length].id;
  context.open(lastPick);
};
actions.nextStep = async el => {
  const item = byId(el.dataset.id);
  if (item.type === 'book') { context.open(item.id, 'page'); return; }
  try {
    if (item.type === 'film') await save(withStatus(item, 'done'));
    else {
      const p = item.progress, last = p.episodes && (p.episode || 0) >= p.episodes;
      await save({ ...item, progress: last ? { season: (p.season || 1) + 1, episode: 1 } : { ...p, season: p.season || 1, episode: (p.episode || 0) + 1 } });
    }
    context.render();
  } catch (error) { reportError(error, 'Modification non enregistrée.'); }
};

actions.customizeHome = () => {
  const { order, hidden } = prefs.home;
  openSheet('settingsSheet', `${sheetHead('Personnaliser l’accueil')}<div class="sheet-scroll"><div class="group">${order.map((k, i) => `<div class="order-row"><label class="toggle-row"><input type="checkbox" class="switch" data-home="${k}" ${hidden.includes(k) ? '' : 'checked'}><span>${HOME_SECTIONS[k]}</span></label><button type="button" class="icon-btn" data-act="moveSection" data-value="${k}" data-by="-1" aria-label="Monter ${HOME_SECTIONS[k]}" ${i ? '' : 'disabled'}>${icon('up')}</button><button type="button" class="icon-btn" data-act="moveSection" data-value="${k}" data-by="1" aria-label="Descendre ${HOME_SECTIONS[k]}" ${i < order.length - 1 ? '' : 'disabled'}>${icon('down')}</button></div>`).join('')}</div><p class="hint">Une section vide n’apparaît pas.</p></div>`);
};
document.addEventListener('change', e => {
  const k = e.target.dataset?.home;
  if (!k) return;
  prefs.home.hidden = prefs.home.hidden.filter(x => x !== k).concat(e.target.checked ? [] : k);
  savePrefs(); context.render();
});
actions.moveSection = el => {
  const { order } = prefs.home, i = order.indexOf(el.dataset.value), j = i + Number(el.dataset.by);
  [order[i], order[j]] = [order[j], order[i]];
  savePrefs(); context.render(); actions.customizeHome();
};
