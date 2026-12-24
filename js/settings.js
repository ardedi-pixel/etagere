// Réglages : apparence, sauvegarde et restauration, recherche en ligne, genres et collections, corbeille.
import * as db from './db.js';
import { items, trashed, prefs, savePrefs, saveMany, untrash, erase, byId, load, backupState, markBackedUp } from './store.js';
import { TYPES, isBaseCategory, collectionsOf, categoryName, isProduct } from './model.js';
import { buildBackup, readBackup } from './backup.js';
import { $, esc, icon, plural, formatDate, actions, openSheet, sheetHead, notify, reportError, coverHtml } from './ui.js';

const context = {};
export const connect = fns => Object.assign(context, fns);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let scope = 'all', prepared = null, copyInfo = null;
const group = (title, body) => `<section class="block"><h2>${title}</h2>${body}</section>`;
const segments = (label, act, value, options) => `<div class="segments" role="radiogroup" aria-label="${label}">${options.map(([v, l]) => `<button type="button" role="radio" data-act="${act}" data-value="${v}" aria-checked="${String(value) === v}">${l}</button>`).join('')}</div>`;

function render() {
  const all = items(), { last, stale } = backupState(), bin = trashed(), own = customNames();
  const scopes = [['all', 'Toute la collection'], ['watchlist', 'Watchlist'], ['wishlist', 'Wishlist'], ...Object.entries(TYPES).filter(([t]) => t !== 'wishlist').map(([t, v]) => [`type:${t}`, v.many]), ...collectionsOf(all).map(c => [`collection:${c}`, `Collection ${c}`])];
  openSheet('settingsSheet', `${sheetHead('Réglages')}<div class="sheet-scroll">
    ${group('Apparence', segments('Apparence', 'setTheme', prefs.theme, [['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']]))}
    ${group('Sauvegarde', `<p class="hint" id="backupStatus">${!last ? 'Aucune sauvegarde pour l’instant.' : `Dernière sauvegarde complète : ${formatDate(last)}. ${stale ? 'Des fiches ont changé depuis.' : 'Tout est sauvegardé.'}`} Le fichier contient les fiches et leurs images.</p>
      <label class="select-row"><span>Contenu</span><select id="exportScope">${scopes.map(([v, l]) => `<option value="${esc(v)}" ${v === scope ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <button type="button" class="row-btn" data-act="exportData">Exporter</button>
      <label class="row-btn" for="restoreInput">Restaurer une sauvegarde</label>
      <p class="sheet-message" role="status"></p>
      ${copyInfo ? `<p class="hint">Copie de sécurité faite avant la mise à jour du ${formatDate(copyInfo.at)} : ${plural(copyInfo.count, 'fiche')}.</p><button type="button" class="row-btn" data-act="exportCopy">Exporter cette copie</button>` : ''}`)}
    ${group('Affiches et couvertures en ligne', `<label class="toggle-row"><span>Chercher en ligne</span><input type="checkbox" class="switch" id="onlineSwitch" ${prefs.online ? 'checked' : ''}></label><p class="hint">Le titre, l’auteur ou l’ISBN est envoyé à Wikipédia, TVmaze ou Open Library pour trouver l’affiche. Tes images et le reste de ta collection ne quittent jamais l’appareil.</p>`)}
    ${own.length ? group('Mes genres et collections', `<div class="group">${own.map((o, i) => `<div class="order-row"><span>${esc(o.name)}<small>${o.label}</small></span><button type="button" class="icon-btn" data-act="renameLabel" data-i="${i}" aria-label="Renommer ${esc(o.name)}">${icon('edit')}</button><button type="button" class="icon-btn" data-act="removeLabel" data-i="${i}" aria-label="Retirer ${esc(o.name)} de toutes les fiches">${icon('close')}</button></div>`).join('')}</div>`) : ''}
    ${bin.length ? group('Corbeille', `<p class="hint">Effacée définitivement au bout de 30 jours.</p><div class="group">${bin.map(i => `<div class="order-row" data-id="${esc(i.id)}">${coverHtml(i)}<span>${esc(i.name)}<small>Supprimé le ${formatDate(i.deletedAt, false)}</small></span><button type="button" class="text-btn strong" data-act="restoreItem">Remettre</button></div>`).join('')}</div><button type="button" class="row-btn danger" data-act="emptyTrash">Vider la corbeille</button>`) : ''}
    ${group('Stockage', '<p class="hint" id="storageStatus"></p>')}
    <details class="block"><summary>Lecture des captures et confidentialité</summary>
      <p class="hint">Les captures sont analysées sur l’appareil par lecture de texte (OCR). L’app ne reconnaît pas les images elles-mêmes : une affiche sans texte lisible reste à compléter à la main.</p>
      <p class="hint">Avec la recherche en ligne, le titre lu est comparé à un catalogue. S’il correspond, la fiche est identifiée avec certitude et reçoit l’affiche officielle.</p>
      <p class="hint">Un lien d’achat n’est jamais deviné. Une adresse lisible sur la capture est seulement proposée.</p></details>
    <p class="version">Étagère ${context.version}</p></div>`);
  renderStorage();
}
async function renderStorage() {
  const s = await db.storageStatus(), parts = [];
  if (s.usage != null) parts.push(`${(s.usage / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo utilisés sur cet appareil.`);
  if (s.persisted === false) parts.push('Le navigateur ne garantit pas la conservation des données : exporte une sauvegarde de temps en temps.');
  if (isIOS()) parts.push(isStandalone() ? 'Supprimer l’icône de l’écran d’accueil efface aussi les fiches.' : 'Tu es dans Safari. L’app de l’écran d’accueil a son propre stockage : ajoute tes fiches depuis son icône.');
  if ($('storageStatus')) $('storageStatus').textContent = parts.join(' ');
}

actions.openSettings = async () => {
  scope = 'all';
  copyInfo = await db.safetyCopyInfo().catch(() => null);
  render();
  prepare().catch(error => console.warn('Préparation de la sauvegarde', error));
};
$('settingsSheet').addEventListener('close', () => { prepared = null; }); // libère la mémoire
actions.setTheme = el => { prefs.theme = el.dataset.value; savePrefs(); context.applyTheme(); render(); };
$('settingsSheet').addEventListener('change', e => {
  if (e.target.id === 'onlineSwitch') { prefs.online = e.target.checked; savePrefs(); }
  if (e.target.id === 'exportScope') { scope = e.target.value; prepared = null; prepare().catch(() => {}); }
});

// --- Exporter --------------------------------------------------------------------------
function inScope(item) {
  const [kind, ...rest] = scope.split(':'), value = rest.join(':');
  return { all: true, watchlist: !isProduct(item), wishlist: isProduct(item), type: item.type === value, collection: item.collections.includes(value) }[kind];
}
// Le fichier est préparé dès l'ouverture : iOS n'accepte le partage que juste après un toucher.
function prepare() {
  if (!prepared) {
    const label = scope === 'all' ? '' : scope.replace(/^\w+:/, '').normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase();
    const job = prepared = { ready: false, promise: buildBackup(items().filter(inScope), db.getImage, label).then(b => { job.ready = true; return b; }) };
    job.promise.catch(() => { if (prepared === job) prepared = null; });
  }
  return prepared.promise;
}
async function share(backup, wasReady) {
  if (!backup.count) { notify('Il n’y a aucune fiche à exporter.'); return false; }
  const files = [backup.file];
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files, title: 'Sauvegarde Étagère' }); return true; } catch (error) {
      if (error.name === 'AbortError') return false;
      if (error.name === 'NotAllowedError' && !wasReady) { notify('Le fichier est prêt : touche encore « Exporter ».'); return false; }
    }
  }
  const url = URL.createObjectURL(backup.file), a = Object.assign(document.createElement('a'), { href: url, download: backup.file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20_000);
  return true;
}
actions.exportData = async () => {
  try {
    const ready = prepared?.ready, full = scope === 'all';
    if (await share(await prepare(), ready) && full) { markBackedUp(); render(); context.render(); }
  } catch (error) { reportError(error, 'Sauvegarde impossible.'); }
};
let copyFile = null;
actions.exportCopy = async () => {
  try { const ready = Boolean(copyFile); copyFile ||= await buildBackup(await db.readSafetyCopy(), async () => null, 'copie-de-securite'); await share(copyFile, ready); }
  catch (error) { reportError(error, 'Export impossible.'); }
};
/** Export de secours quand la base n'a pas pu être mise à jour. */
actions.exportRaw = async () => { try { await share(await buildBackup(await db.readRaw(), async () => null, 'secours'), true); } catch (error) { reportError(error, 'Export impossible.'); } };

// --- Restaurer --------------------------------------------------------------------------
$('restoreInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const { changes, added, updated, invalid } = readBackup(await file.text(), await db.getAllItems());
    if (changes.length) { await saveMany(changes); await load(); context.render(); render(); }
    const parts = [added && plural(added, 'fiche ajoutée', 'fiches ajoutées'), updated && plural(updated, 'fiche mise à jour', 'fiches mises à jour'), invalid && plural(invalid, 'entrée abîmée ignorée', 'entrées abîmées ignorées')].filter(Boolean);
    notify(`${parts.join(', ') || 'Tout était déjà là'}.`);
  } catch (error) { notify(error.message || 'Restauration impossible.', { error: true }); }
});

// --- Genres et collections créés par l'utilisateur ------------------------------------------
function customNames() {
  const genres = new Map();
  for (const i of items()) if (i.category !== i.type && !isBaseCategory(i.type, i.category)) genres.set(i.category, `Genre, ${TYPES[i.type].many.toLowerCase()}`);
  return [...collectionsOf(items()).map(name => ({ kind: 'collection', name, label: 'Collection' })), ...[...genres].map(([name, label]) => ({ kind: 'genre', name, label }))];
}
async function relabel({ kind, name }, to) {
  const next = items().filter(i => (kind === 'genre' ? i.category === name : i.collections.includes(name))).map(i => ({ item: { ...i, updatedAt: Date.now(), ...(kind === 'genre' ? { category: to || (i.type === 'book' ? 'autre-livre' : i.type) } : { collections: [...new Set(i.collections.flatMap(c => (c === name ? (to ? [to] : []) : [c])))] }) } }));
  try { await saveMany(next); context.render(); render(); } catch (error) { reportError(error, 'Modification impossible.'); }
}
actions.renameLabel = el => {
  const target = customNames()[el.dataset.i], row = el.closest('.order-row');
  row.innerHTML = `<form class="input-row"><input maxlength="40" value="${esc(categoryName(target.name))}" aria-label="Nouveau nom" enterkeyhint="done"><button class="side-btn">Renommer</button></form>`;
  row.querySelector('input').focus();
  row.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const to = row.querySelector('input').value.trim(); if (to) relabel(target, to); });
};
actions.removeLabel = el => relabel(customNames()[el.dataset.i], '');

// --- Corbeille --------------------------------------------------------------------------------
actions.restoreItem = async el => { try { await untrash(byId(el.closest('[data-id]').dataset.id)); context.render(); render(); } catch (error) { reportError(error, 'Impossible de remettre la fiche.'); } };
actions.emptyTrash = async el => {
  if (!el.dataset.sure) { el.dataset.sure = '1'; el.textContent = 'Toucher encore pour effacer définitivement'; return; }
  try { await erase(trashed().map(i => i.id)); render(); } catch (error) { reportError(error, 'Impossible de vider la corbeille.'); }
};
