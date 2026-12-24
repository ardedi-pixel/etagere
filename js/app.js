// Démarrage, navigation et mises à jour. Chaque écran a son module.
import * as store from './store.js';
import * as library from './library.js';
import * as home from './home.js';
import * as detail from './detail.js';
import * as journal from './journal.js';
import * as settings from './settings.js';
import * as form from './form.js';
import * as imports from './imports.js';
import { compare } from './compare.js';
import { SafetyCopyError, requestPersistence } from './db.js';
import { isProduct } from './model.js';
import { $, icon, LOGO, actions } from './ui.js';

const APP_VERSION = '3.0.0';
const { prefs, savePrefs } = store;
const TABS = { home: 'Accueil', watchlist: 'Watchlist', wishlist: 'Wishlist', search: 'Recherche' };

// --- Navigation -------------------------------------------------------------------
const scrolls = {};
function go(tab, { keep = false } = {}) {
  if (prefs.tab === tab && !keep) { window.scrollTo({ top: 0, behavior: 'smooth' }); render(); return; }
  scrolls[prefs.tab] = window.scrollY;
  library.stopPicking();
  prefs.tab = tab;
  savePrefs();
  render();
  window.scrollTo(0, keep ? 0 : scrolls[tab] || 0);
}
const tabButton = t => `<button type="button" class="tab" data-act="go" data-value="${t}" ${prefs.tab === t ? 'aria-current="page"' : ''}>${icon(t)}<span>${TABS[t]}</span></button>`;
const iconButton = (act, name, label, extra = '') => `<button type="button" class="icon-btn" data-act="${act}" aria-label="${label}">${icon(name)}${extra}</button>`;
function render() {
  const { tab } = prefs, f = prefs[tab], dot = store.backupNeeded() ? '<span class="dot"></span>' : '';
  $('appbar').innerHTML = tab === 'home' ? `${LOGO}<h1>Étagère</h1>${iconButton('openJournal', 'journal', 'Journal')}${iconButton('openSettings', 'settings', 'Réglages', dot)}`
    : `<h1>${TABS[tab]}</h1>${tab === 'search' ? '' : `<span class="summary" id="summary"></span>${iconButton('toggleView', f.view === 'grid' ? 'list' : 'grid', f.view === 'grid' ? 'Afficher en liste' : 'Afficher en grille')}${iconButton('openFilters', 'filter', 'Filtrer et trier', f.category || f.collection || f.starred || f.sort !== 'recent' ? '<span class="dot"></span>' : '')}`}`;
  $('tabbar').innerHTML = `${tabButton('home')}${tabButton('watchlist')}<button type="button" class="tab-add" data-act="add" aria-label="Ajouter">${icon('plus')}</button>${tabButton('wishlist')}${tabButton('search')}`;
  if (tab === 'home') home.renderHome(); else library.renderLibrary(tab);
}
actions.go = el => go(el.dataset.value);
actions.add = () => {
  const product = prefs.tab === 'wishlist', { type } = prefs.watchlist;
  form.openForm({ mode: 'new', type: product ? 'wishlist' : prefs.tab === 'watchlist' && type !== 'all' ? type : 'film' });
};

const installHint = () => (settings.isIOS() && !settings.isStandalone() ? '<p class="install-hint">Pour installer l’app : Partager, puis « Sur l’écran d’accueil ». Ajoute tes fiches depuis l’icône : l’app installée ne partage pas ses données avec Safari.</p>' : '');
const edit = item => form.openForm({ mode: 'edit', item });
library.connect({ render, go, edit, open: detail.openDetail, compare });
home.connect({ render, open: detail.openDetail, installHint, go: tab => go(tab), collection: name => { library.searchIn(name); go('search', { keep: true }); } });
detail.connect({ render, edit });
journal.connect({ open: detail.openDetail });
settings.connect({ render, applyTheme, version: APP_VERSION });
form.connect(imports.formEvents);
imports.connect({
  render,
  // Fiche enregistrée : rester où l'on est après une modification, montrer la nouvelle fiche après un ajout.
  arrived(item, last, mode) { detail.refreshDetail(); if (mode !== 'edit' && last && prefs.tab !== 'home') go(isProduct(item) ? 'wishlist' : 'watchlist', { keep: true }); else render(); }
});

function applyTheme() {
  if (prefs.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = prefs.theme;
}

// --- Démarrage ------------------------------------------------------------------------
async function init() {
  try {
    await store.load();
    render();
    requestPersistence();
    imports.resumeDraft().catch(error => console.warn('Brouillon', error));
  } catch (error) {
    console.error(error);
    const space = error instanceof SafetyCopyError;
    $('screen').innerHTML = `<div class="empty"><h2>${space ? 'Mise à jour en attente' : 'Stockage indisponible'}</h2><p>${space ? 'Tes fiches sont intactes. Il manque de la place sur l’appareil pour en faire une copie avant la mise à jour : libère un peu d’espace, puis réessaie.' : 'Ferme les autres onglets d’Étagère et quitte la navigation privée, puis réessaie.'}</p><button type="button" class="primary-btn" data-act="reload">Réessayer</button><button type="button" class="quiet-btn" data-act="exportRaw">Exporter mes fiches</button></div>`;
  }
  registerServiceWorker();
}
actions.reload = () => location.reload();

// --- Mises à jour : vérifiées à l'ouverture et à chaque retour dans l'app. La nouvelle version est
// téléchargée en arrière-plan ; le bouton n'apparaît que lorsqu'elle est prête. ----------------------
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

document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
init();
