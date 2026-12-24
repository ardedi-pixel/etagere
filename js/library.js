// Listes : watchlist, wishlist et recherche dans toute la collection.
import { items, prefs, savePrefs, byId, save, trash, untrash, showImages } from './store.js';
import { TYPES, WATCH_TYPES, isProduct, statusesFor, statusLabel, withStatus, matchesSearch, sortItems, sortsFor, categoriesFor, categoryName, collectionsOf, kindLabel, progressOf, totalPrice, shopOf, hostOf, lastDate, PRIORITIES } from './model.js';
import { $, esc, icon, typeIcon, money, formatDate, plural, coverHtml, ribbon, actions, menu, openSheet, closeSheet, sheetHead, setHtml, toast, reportError, gestures } from './ui.js';

const PAGE = 60; // fiches affichées d'un coup ; la suite arrive en faisant défiler
const search = { text: '', type: 'all', collection: '' };
let tab = 'watchlist', visible = [], shown = PAGE, view = '', settleTimer, picking = null;
const context = {}; // fourni par app.js : ouvrir une fiche, en ajouter une…
export const connect = fns => Object.assign(context, fns);
export const searchIn = collection => Object.assign(search, { text: '', type: 'all', collection });

// --- Fiches ----------------------------------------------------------------------
const doneLabel = item => (isProduct(item) ? (item.done ? 'Remettre à acheter' : 'Marquer comme acheté') : item.done ? 'Remettre à découvrir' : 'Marquer comme terminé');
const checkHtml = item => `<button type="button" class="check-btn" data-act="toggleDone" aria-pressed="${item.done}" aria-label="${esc(`${doneLabel(item)} : ${item.name}`)}"><span>${icon('check')}</span></button>`;
function second(item) {
  if (isProduct(item)) return item.price || (item.done && lastDate(item) ? '' : shopOf(item));
  return item.creator;
}
function third(item) {
  if (item.done && lastDate(item)) return `${statusLabel('done', isProduct(item))} le ${formatDate(lastDate(item), false)}`;
  if (item.status === 'doing') return progressOf(item)?.label || 'En cours';
  if (isProduct(item)) return item.price ? shopOf(item) : '';
  return kindLabel(item);
}
const bar = item => { const r = item.status === 'doing' ? progressOf(item)?.ratio : null; return r == null ? '' : `<span class="bar"><i style="width:${Math.round(r * 100)}%"></i></span>`; };
const shopLink = item => (isProduct(item) && item.url && !item.done ? `<a class="shop-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`Page d’achat de ${item.name}`)}">${esc(hostOf(item.url))}${icon('external')}</a>` : '');
const text = (item, list) => `<span class="card-title">${esc(item.name)}</span>${second(item) ? `<span class="card-sub">${esc(second(item))}</span>` : ''}${third(item) && (list || !shopLink(item)) ? `<span class="card-cat">${esc(third(item))}</span>` : ''}`;

export function cardHtml(item, list = prefs[isProduct(item) ? 'wishlist' : 'watchlist'].view === 'list') {
  const picked = picking?.has(item.id) ? 'picked' : '';
  if (list) {
    return `<article class="row ${item.done ? 'done' : ''} ${picked}" data-id="${esc(item.id)}"><span class="swipe right">${icon('check')}${isProduct(item) ? 'Acheté' : 'Terminé'}</span><span class="swipe left">Supprimer${icon('trash')}</span>
      <div class="row-front"><button type="button" class="card-main" data-act="openItem"><span class="cover-wrap">${coverHtml(item)}${ribbon(item)}</span><span class="card-text">${text(item, true)}${bar(item)}</span></button>${checkHtml(item)}</div></article>`;
  }
  return `<article class="card ${item.done ? 'done' : ''} ${picked}" data-id="${esc(item.id)}">
    <button type="button" class="card-main" data-act="openItem"><span class="cover-wrap">${coverHtml(item)}${ribbon(item)}${bar(item)}</span><span class="card-text">${text(item)}</span></button>${checkHtml(item)}${shopLink(item)}</article>`;
}

// --- Écran -------------------------------------------------------------------------
const inTab = item => tab === 'search' || isProduct(item) === (tab === 'wishlist');
const activeFilters = f => Boolean(f.category || f.collection || f.starred);

export function renderLibrary(current) {
  tab = current;
  const product = tab === 'wishlist', f = prefs[tab], pool = items().filter(inTab);
  let head;
  if (tab === 'search') {
    const names = collectionsOf(items());
    head = `<label class="search">${icon('search')}<input id="searchInput" type="search" placeholder="Titre, auteur, note, collection" value="${esc(search.text)}" autocomplete="off" autocorrect="off" enterkeyhint="search" aria-label="Rechercher dans toute la collection"><button type="button" class="clear-btn" data-act="clearSearch" aria-label="Effacer la recherche" ${search.text ? '' : 'hidden'}>${icon('close')}</button></label>
      <div class="segments" role="group" aria-label="Type">${['all', ...Object.keys(TYPES)].map(t => `<button type="button" data-act="searchType" data-value="${t}" aria-pressed="${search.type === t}">${t === 'all' ? 'Tout' : TYPES[t].many}</button>`).join('')}</div>
      ${names.length ? `<div class="chips scroll-x" role="group" aria-label="Collections">${names.map(n => `<button type="button" class="chip" data-act="searchCollection" data-value="${esc(n)}" aria-pressed="${search.collection === n}">${esc(n)}</button>`).join('')}</div>` : ''}`;
  } else {
    head = `${product ? '' : `<div class="segments" role="group" aria-label="Type d’œuvre">${['all', ...WATCH_TYPES].map(t => `<button type="button" data-act="setType" data-value="${t}" aria-pressed="${f.type === t}">${t === 'all' ? 'Tout' : TYPES[t].many}</button>`).join('')}</div>`}
      <div class="status-tabs scroll-x" id="statusTabs" role="group" aria-label="Statut"></div>
      ${activeFilters(f) ? `<div class="chips wrap active-filters">${[f.starred && ['starred', product ? 'Urgents' : 'Prioritaires'], f.category && ['category', categoryName(f.category)], f.collection && ['collection', f.collection]].filter(Boolean).map(([k, l]) => `<button type="button" class="chip on" data-act="dropFilter" data-value="${k}" aria-label="Retirer le filtre ${esc(l)}">${esc(l)}${icon('close')}</button>`).join('')}</div>` : ''}`;
  }
  $('screen').innerHTML = `${pool.length || tab === 'search' ? `<div class="controls">${head}</div>` : ''}<div id="grid"></div><div class="empty" id="emptyState" hidden></div>`;
  renderList();
}

function matching() {
  const f = tab === 'search' ? search : prefs[tab], q = search.text.trim();
  return items().filter(item => {
    if (!inTab(item) || (f.type && f.type !== 'all' && item.type !== f.type)) return false;
    if (f.category && item.category !== f.category) return false;
    if (f.collection && !item.collections.includes(f.collection)) return false;
    if (f.starred && !(item.priority > (isProduct(item) ? 1 : 0))) return false;
    return tab !== 'search' || !q || matchesSearch(item, q);
  });
}

function renderCounts(list) {
  if (!$('statusTabs')) return;
  const product = tab === 'wishlist', f = prefs[tab];
  $('statusTabs').innerHTML = [...statusesFor(product), 'all'].map(s => {
    const n = s === 'all' ? 0 : list.filter(i => i.status === s).length;
    return s !== 'all' && !n && ['doing', 'dropped'].includes(s) && f.status !== s ? '' : `<button type="button" data-act="setStatus" data-value="${s}" aria-pressed="${f.status === s}">${s === 'all' ? 'Tout' : statusLabel(s, product, true)}${n ? ` <span>${n.toLocaleString('fr-FR')}</span>` : ''}</button>`;
  }).join('');
  const total = product ? totalPrice(list.filter(i => !i.done)) : 0;
  if ($('summary')) $('summary').textContent = total ? money(total) : '';
}

const useList = () => tab === 'search' || prefs[tab].view === 'list';
export function renderList() {
  clearTimeout(settleTimer);
  const list = matching(), f = prefs[tab];
  renderCounts(list);
  visible = tab === 'search' ? sortItems(list, 'recent') : sortItems(list.filter(i => f.status === 'all' || i.status === f.status), f.sort);
  // Même liste (fiche modifiée, cochée…) : garder ce qui était affiché, donc la position. Autre liste : repartir du haut.
  const now = JSON.stringify([tab, f, search]);
  if (now !== view) { view = now; shown = PAGE; }
  $('grid').className = useList() ? 'rows' : `grid ${tab}`;
  setHtml($('grid'), visible.slice(0, shown).map(i => cardHtml(i, useList())).join(''));
  watchEnd();
  renderEmpty();
}

function renderEmpty() {
  $('emptyState').hidden = visible.length > 0;
  if (visible.length) return;
  const any = items().some(inTab), product = tab === 'wishlist';
  const [title, body, button] = tab === 'search' ? (any ? ['Aucun résultat', 'Essaie un autre mot ou un autre type.'] : ['Rien à chercher pour l’instant', 'Tes films, séries, livres et articles se retrouveront ici.'])
    : any ? (activeFilters(prefs[tab]) ? ['Aucune fiche avec ces filtres', 'Retire un filtre pour élargir la liste.'] : ['Rien dans cette liste', 'Choisis un autre statut ou un autre type.'])
      : product ? ['Ta wishlist est vide', 'Ajoute un article à la main, ou importe la capture d’une page produit.', true]
        : ['Ta watchlist est vide', 'Ajoute un film, une série ou un livre, à la main ou depuis des captures d’écran.', true];
  $('emptyState').innerHTML = `<div class="empty-shelf" aria-hidden="true"><i></i><i></i><i></i></div><h2>${title}</h2><p>${body}</p>${button ? `<button type="button" class="primary-btn" data-act="add">Ajouter</button>` : ''}`;
}

const endObserver = new IntersectionObserver(entries => {
  if (!entries.some(e => e.isIntersecting) || !$('grid') || shown >= visible.length) return;
  $('grid').insertAdjacentHTML('beforeend', visible.slice(shown, shown + PAGE).map(i => cardHtml(i, useList())).join(''));
  showImages($('grid'));
  shown += PAGE;
  watchEnd();
}, { rootMargin: '1500px' });
function watchEnd() { endObserver.disconnect(); if (shown < visible.length) endObserver.observe($('gridEnd')); }

// --- Filtres et recherche --------------------------------------------------------------
const refresh = () => { savePrefs(); context.render(); };
const set = (key, value) => { prefs[tab][key] = value; refresh(); };
actions.setType = el => { prefs[tab].category = ''; set('type', el.dataset.value); };
actions.setStatus = el => set('status', el.dataset.value);
actions.dropFilter = el => set(el.dataset.value, el.dataset.value === 'starred' ? false : '');
actions.toggleView = () => set('view', prefs[tab].view === 'grid' ? 'list' : 'grid');
actions.searchType = el => { search.type = el.dataset.value; context.render(); };
actions.searchCollection = el => { search.collection = search.collection === el.dataset.value ? '' : el.dataset.value; context.render(); };
actions.clearSearch = () => { search.text = ''; context.render(); $('searchInput').focus(); };
document.addEventListener('input', e => {
  if (e.target.id !== 'searchInput') return;
  search.text = e.target.value;
  document.querySelector('.clear-btn').hidden = !search.text;
  renderList();
});

actions.openFilters = () => {
  const product = tab === 'wishlist', f = prefs[tab], pool = items().filter(i => inTab(i) && (product || f.type === 'all' || i.type === f.type));
  const types = product ? ['wishlist'] : f.type === 'all' ? WATCH_TYPES : [f.type];
  const categories = [...new Map(types.flatMap(t => categoriesFor(t, pool, { usedOnly: true })).map(c => [c.value, c])).values()];
  const group = (label, key, options, reset) => (options.length ? `<div class="field"><span class="field-label">${label}</span><div class="chips wrap">${options.map(o => `<button type="button" class="chip" data-act="pickFilter" data-key="${key}" data-reset="${reset}" data-value="${esc(o.value)}" aria-pressed="${f[key] === o.value}">${esc(o.label)}</button>`).join('')}</div></div>` : '');
  openSheet('filterSheet', `${sheetHead('Filtrer et trier', `<button type="button" class="text-btn" data-act="resetFilters">Effacer</button>`)}<div class="sheet-scroll">
    ${group('Trier par', 'sort', sortsFor(product), 'recent')}
    <div class="field"><span class="field-label">Afficher</span><div class="chips wrap"><button type="button" class="chip" data-act="pickStarred" aria-pressed="${f.starred}">${product ? 'Seulement les urgents' : 'Seulement les prioritaires'}</button></div></div>
    ${group(product ? 'Catégorie' : 'Genre', 'category', categories, '')}
    ${group('Collection', 'collection', collectionsOf(pool).map(c => ({ value: c, label: c })), '')}</div>`);
};
const refilter = () => { refresh(); actions.openFilters(); };
actions.pickFilter = el => { const { key, value, reset } = el.dataset; prefs[tab][key] = prefs[tab][key] === value ? reset : value; refilter(); };
actions.pickStarred = () => { prefs[tab].starred = !prefs[tab].starred; refilter(); };
actions.resetFilters = () => { Object.assign(prefs[tab], { category: '', collection: '', starred: false, sort: 'recent' }); refresh(); closeSheet('filterSheet'); };

// --- Actions sur une fiche -----------------------------------------------------------------
const idOf = el => el.closest('[data-id]')?.dataset.id;
actions.openItem = el => { if (picking) togglePick(idOf(el)); else context.open(idOf(el)); };

// La fiche cochée reste en place un instant (un second toucher annule), puis change de liste.
actions.toggleDone = el => toggleDone(idOf(el));
async function toggleDone(id) {
  const item = byId(id);
  let next;
  try { next = await save(withStatus(item, item.done ? 'todo' : 'done')); }
  catch (error) { reportError(error, 'Modification non enregistrée.'); return; }
  document.querySelectorAll(`#screen [data-id="${CSS.escape(id)}"]`).forEach(card => {
    card.classList.toggle('done', next.done);
    const btn = card.querySelector('.check-btn');
    btn?.setAttribute('aria-pressed', next.done);
    btn?.setAttribute('aria-label', `${doneLabel(next)} : ${next.name}`);
  });
  if (prefs.tab !== 'home') renderCounts(matching());
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => context.render(), 1500);
}

export async function removeItem(item) {
  try { await trash(item); } catch (error) { reportError(error, 'Suppression impossible.'); return; }
  context.render();
  toast(`« ${item.name.slice(0, 32)} » supprimé`, { action: 'Annuler', onAction: async () => {
    try { await untrash(byId(item.id)); context.render(); } catch (error) { reportError(error, 'Restauration impossible.'); }
  } });
}

export function itemMenu(id) {
  const item = byId(id), product = isProduct(item);
  const update = async next => { try { await save(next); context.render(); } catch (error) { reportError(error, 'Modification non enregistrée.'); } };
  menu(item.name, [
    ...statusesFor(product).filter(s => s !== item.status).map(s => ({ label: statusLabel(s, product), icon: { todo: 'watchlist', doing: 'play', done: 'check', dropped: 'close' }[s], run: () => update(withStatus(item, s)) })),
    product ? { label: 'Priorité', icon: 'ribbon', run: () => menu('Priorité d’achat', PRIORITIES.map(p => ({ label: p.label, icon: 'ribbon', checked: item.priority === p.value, run: () => update({ ...item, priority: p.value }) }))) }
      : { label: item.priority ? 'Retirer des priorités' : 'Mettre en priorité', icon: 'ribbon', run: () => update({ ...item, priority: item.priority ? 0 : 1 }) },
    ...(product && !picking ? [{ label: 'Comparer avec…', icon: 'compare', run: () => { startPicking(id); } }] : []),
    { label: 'Modifier', icon: 'edit', run: () => context.edit(item) },
    { label: 'Supprimer', icon: 'trash', danger: true, run: () => removeItem(item) }
  ]);
}
gestures($('screen'), { onHold: id => itemMenu(id), onSwipe: (id, side) => (side === 'right' ? toggleDone(id) : removeItem(byId(id))) });

// --- Choix des articles à comparer ------------------------------------------------------------
function startPicking(id) {
  picking = new Set([id]);
  if (tab !== 'wishlist' || prefs.tab !== 'wishlist') { context.go('wishlist'); } else context.render();
  renderPicking();
}
export function stopPicking() { if (!picking) return; picking = null; $('selectBar').hidden = true; }
function togglePick(id) {
  if (picking.has(id)) picking.delete(id); else if (picking.size < 4) picking.add(id);
  document.querySelector(`#grid [data-id="${CSS.escape(id)}"]`)?.classList.toggle('picked', picking.has(id));
  renderPicking();
}
function renderPicking() {
  $('selectBar').hidden = false;
  $('selectBar').innerHTML = `<button type="button" class="text-btn" data-act="cancelPicking">Annuler</button><span>${picking.size < 2 ? 'Touche les articles à comparer' : plural(picking.size, 'article')}</span><button type="button" class="text-btn strong" data-act="comparePicked" ${picking.size < 2 ? 'disabled' : ''}>Comparer</button>`;
}
actions.cancelPicking = () => { stopPicking(); context.render(); };
actions.comparePicked = () => { const ids = [...picking]; stopPicking(); context.render(); context.compare(ids.map(byId)); };
