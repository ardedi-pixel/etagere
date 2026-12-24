// Fiche ouverte : tout s'y modifie directement et s'enregistre aussitôt.
import { items, byId, save } from './store.js';
import { TYPES, isProduct, statusesFor, statusLabel, withStatus, withPrice, normalizePrice, euros, PRIORITIES, progressOf, kindLabel, shopOf, hostOf, collectionsOf, isoDay } from './model.js';
import { $, esc, icon, money, formatDate, coverHtml, ribbon, actions, openSheet, closeSheet, setHtml, reportError } from './ui.js';
import { removeItem } from './library.js';

const context = {};
export const connect = fns => Object.assign(context, fns);
let id = null, notesTimer;

const FIELDS = { series: [['season', 'Saison'], ['episode', 'Épisode'], ['episodes', 'Sur']], book: [['page', 'Page'], ['pages', 'Sur'], ['chapter', 'Chapitre']] };
const EVENTS = { start: 'Commencé', end: 'Terminé', drop: 'Abandonné' };

export function openDetail(itemId, focus) {
  id = itemId;
  const d = openSheet('detailSheet', html(byId(id)));
  d.querySelector('.sheet-scroll').scrollTop = 0;
  if (focus) { const input = d.querySelector(`[data-progress="${focus}"]`); input?.scrollIntoView({ block: 'center' }); input?.focus(); input?.select(); }
}
export const refreshDetail = () => {
  if (!$('detailSheet').open) return;
  const item = byId(id);
  if (!item || item.deletedAt) { closeSheet('detailSheet'); return; }
  const top = $('detailSheet').querySelector('.sheet-scroll').scrollTop;
  setHtml($('detailSheet'), html(item));
  $('detailSheet').querySelector('.sheet-scroll').scrollTop = top;
};
async function change(next) {
  clearTimeout(notesTimer);
  const notes = $('detailSheet').querySelector('[data-detail="notes"]')?.value ?? next.notes; // texte en cours de frappe
  try { await save({ ...next, notes }); refreshDetail(); context.render(); }
  catch (error) { reportError(error, 'Modification non enregistrée.'); }
}
const block = (title, body, extra = '') => `<section class="block"><div class="section-head"><h2>${title}</h2>${extra}</div>${body}</section>`;

function html(item) {
  const product = isProduct(item);
  return `<div class="sheet-form"><header class="sheet-head"><button type="button" class="icon-btn" data-act="closeSheet" aria-label="Fermer">${icon('down')}</button><strong class="sheet-title"></strong><span class="sheet-right"><button type="button" class="text-btn strong" data-act="editItem">Modifier</button></span></header>
  <p class="form-error" role="alert"></p>
  <div class="sheet-scroll detail">
    <div class="stand"><div class="stand-cover">${coverHtml(item)}${ribbon(item)}</div></div>
    <h1>${esc(item.name)}</h1>
    <p class="byline">${esc([item.creator, kindLabel(item)].filter(Boolean).join('\n'))}</p>
    ${product ? productHtml(item) : ''}
    <div class="segments status" role="radiogroup" aria-label="Statut">${statusesFor(product).map(s => `<button type="button" role="radio" data-act="detailStatus" data-value="${s}" aria-checked="${item.status === s}">${statusLabel(s, product)}</button>`).join('')}</div>
    ${progressHtml(item)}
    ${item.done || item.rating || item.status === 'dropped' ? `<div class="rating" role="radiogroup" aria-label="Ma note">${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" data-act="rate" data-value="${n}" aria-checked="${item.rating === n}" aria-label="${n} sur 5" class="${n <= item.rating ? 'on' : ''}">${icon('star')}</button>`).join('')}</div>` : ''}
    ${product ? '' : `<label class="toggle-row"><span>Prioritaire</span><input type="checkbox" class="switch" data-detail="priority" ${item.priority ? 'checked' : ''}></label>`}
    ${block(product ? 'Notes' : 'Mes impressions', `<textarea data-detail="notes" rows="3" maxlength="4000" aria-label="Notes" placeholder="${product ? 'Taille, couleur, à vérifier avant d’acheter' : 'Ce que tu en retiens'}">${esc(item.notes)}</textarea>`)}
    ${block('Collections', `<div class="chips wrap">${collectionsOf(items()).map(c => `<button type="button" class="chip" data-act="toggleCollection" data-value="${esc(c)}" aria-pressed="${item.collections.includes(c)}">${esc(c)}</button>`).join('')}<button type="button" class="chip new" data-act="newCollection">${icon('plus')}Nouvelle</button></div><form class="input-row" id="collectionForm" hidden><input id="collectionName" maxlength="40" placeholder="Nom de la collection" aria-label="Nom de la collection" enterkeyhint="done"><button class="side-btn">Créer</button></form>`)}
    ${historyHtml(item)}
    ${!product && item.url ? `<a class="row-btn" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${icon('external')}Ouvrir ${esc(hostOf(item.url))}</a>` : ''}
    <button type="button" class="row-btn danger" data-act="deleteItem">${icon('trash')}Supprimer</button>
  </div></div>`;
}

function productHtml(item) {
  const first = item.prices[0], now = euros(item.price), delta = first && now !== null ? now - first.value : 0, max = Math.max(...item.prices.map(p => p.value));
  return `<div class="price-line"><strong>${esc(item.price || 'Prix non renseigné')}</strong>${Math.abs(delta) >= .01 ? `<span class="${delta < 0 ? 'good' : 'bad'}">${delta < 0 ? 'Baisse' : 'Hausse'} de ${money(Math.abs(delta))} depuis le ${formatDate(first.date, false)}</span>` : ''}</div>
    ${item.url ? `<a class="primary-btn wide" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Voir sur ${esc(shopOf(item))}${icon('external')}</a>` : item.shop ? `<p class="hint center">Vu chez ${esc(item.shop)}</p>` : ''}
    <div class="segments" role="radiogroup" aria-label="Priorité d’achat">${PRIORITIES.map(p => `<button type="button" role="radio" data-act="detailPriority" data-value="${p.value}" aria-checked="${item.priority === p.value}">${p.label}</button>`).join('')}</div>
    ${block('Suivi du prix', `${item.prices.length > 1 ? `<div class="price-chart">${item.prices.slice(-8).map(p => `<div><span>${money(p.value).replace(/,00/, '')}</span><i style="height:${Math.max(6, Math.round(p.value / max * 64))}px"></i><small>${formatDate(p.date, false)}</small></div>`).join('')}</div>` : ''}<form class="input-row" id="priceForm"><input id="newPrice" inputmode="decimal" maxlength="30" placeholder="Prix du jour" aria-label="Prix du jour" enterkeyhint="done"><button class="side-btn">Noter</button></form>`)}
    ${item.specs.length ? block('Caractéristiques', `<dl class="specs">${item.specs.map(s => `<div><dt>${esc(s.k)}</dt><dd>${esc(s.v)}</dd></div>`).join('')}</dl>`) : ''}`;
}

function progressHtml(item) {
  const fields = FIELDS[item.type];
  if (!fields || !['doing', 'dropped'].includes(item.status)) return '';
  const p = progressOf(item);
  return `<div class="progress">${p?.ratio == null ? '' : `<span class="bar"><i style="width:${Math.round(p.ratio * 100)}%"></i></span>`}<div class="progress-fields">${fields.map(([k, l]) => `<label><span>${l}</span><input type="number" inputmode="numeric" min="0" max="99999" data-progress="${k}" value="${item.progress[k] || ''}"></label>`).join('')}</div></div>`;
}

function historyHtml(item) {
  const product = isProduct(item);
  if (!item.history.length && !item.done) return '';
  const label = e => (product ? 'Acheté' : EVENTS[e]);
  return block(product ? 'Achat' : 'Dates', `<div class="history">${item.history.map((h, i) => `<div><span>${label(h.event)}</span><input type="date" data-history="${i}" value="${h.date}" max="${isoDay()}" aria-label="${label(h.event)} le"><button type="button" class="icon-btn" data-act="dropDate" data-value="${i}" aria-label="Retirer cette date">${icon('close')}</button></div>`).join('')}</div>
    ${item.done ? `<button type="button" class="quiet-btn left" data-act="addDate">${icon('plus')}${item.history.some(h => h.event === 'end') ? (product ? 'Racheté' : TYPES[item.type].again) : 'Ajouter la date'}</button>` : ''}`);
}

const current = () => byId(id);
actions.editItem = () => context.edit(current());
actions.deleteItem = () => { const item = current(); closeSheet('detailSheet'); removeItem(item); };
actions.detailStatus = el => change(withStatus(current(), el.dataset.value));
actions.detailPriority = el => change({ ...current(), priority: Number(el.dataset.value) });
actions.rate = el => { const n = Number(el.dataset.value); change({ ...current(), rating: current().rating === n ? 0 : n }); };
actions.addDate = () => change({ ...current(), history: [...current().history, { date: isoDay(), event: 'end' }] });
actions.dropDate = el => change({ ...current(), history: current().history.filter((_, i) => i !== Number(el.dataset.value)) });
actions.toggleCollection = el => { const c = el.dataset.value, has = current().collections.includes(c); change({ ...current(), collections: has ? current().collections.filter(x => x !== c) : [...current().collections, c] }); };
actions.newCollection = () => { $('collectionForm').hidden = false; $('collectionName').focus(); };

$('detailSheet').addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'collectionForm') {
    const name = $('collectionName').value.trim();
    if (name) change({ ...current(), collections: [...current().collections, name] });
  } else if (e.target.id === 'priceForm') {
    const price = normalizePrice($('newPrice').value);
    if (euros(price) === null) { reportError(null, 'Saisis un prix en euros, par exemple 49,90.'); return; }
    change(withPrice(current(), price));
  }
});
$('detailSheet').addEventListener('change', e => {
  const el = e.target, item = current();
  if (!item) return;
  if (el.dataset.detail === 'priority') change({ ...item, priority: el.checked ? 1 : 0 });
  else if (el.dataset.detail === 'notes') saveNotes();
  else if (el.dataset.progress) change({ ...item, progress: { ...item.progress, [el.dataset.progress]: Number(el.value) || 0 } });
  else if (el.dataset.history && el.value) change({ ...item, history: item.history.map((h, i) => (i === Number(el.dataset.history) ? { ...h, date: el.value } : h)).sort((a, b) => a.date.localeCompare(b.date)) });
});
// Notes : enregistrées en écrivant (sans redessiner la fiche), et avant que l'app passe en arrière-plan.
$('detailSheet').addEventListener('input', e => { if (e.target.dataset.detail === 'notes') { clearTimeout(notesTimer); notesTimer = setTimeout(saveNotes, 700); } });
export async function saveNotes() {
  clearTimeout(notesTimer);
  const field = $('detailSheet').querySelector('[data-detail="notes"]'), item = current();
  if (!field || !item || field.value.trim() === item.notes) return;
  try { await save({ ...item, notes: field.value }); } catch (error) { reportError(error, 'Notes non enregistrées.'); }
}
$('detailSheet').addEventListener('close', async () => { await saveNotes(); context.render(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && $('detailSheet').open) saveNotes(); });
