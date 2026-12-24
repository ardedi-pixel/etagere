// Briques d'interface communes : icônes, messages, feuilles, menus, gestes.
import { imageHtml, showImages } from './store.js';
import { TYPES, isProduct } from './model.js';

export const $ = id => document.getElementById(id);
export const esc = (v = '') => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;
export const money = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const asDate = v => (typeof v === 'string' ? new Date(`${v}T12:00`) : new Date(v));
export const formatDate = (v, long = true) => asDate(v).toLocaleDateString('fr-FR', long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' });
export function setHtml(el, html) { el.innerHTML = html; showImages(el); }

// Jeu d'icônes dessiné sur la même grille (24 px, trait 1,6, angles à peine arrondis).
const PATHS = {
  home: '<path d="M4 20V4.5h4V20M8 7h4v13M13.2 8l3.6-1 3.4 12.3M3 20h18"/>',
  watchlist: '<path d="M5 4h14v16l-7-4.2L5 20z"/>',
  wishlist: '<path d="M4 11.5V4h7.5L21 13.5 13.5 21z"/><circle cx="8.2" cy="8.2" r="1.2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
  film: '<path d="M4 5h16v14H4zM8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4"/>',
  series: '<path d="M3.5 5h17v11h-17zM8.5 20h7M12 16v4"/>',
  book: '<path d="M6 3.5h13V17H7.5A1.8 1.8 0 0 0 7.5 20.5H19M6 3.5v15.5M9.5 7.5h6"/>',
  article: '<path d="M4 11.5V4h7.5L21 13.5 13.5 21z"/><circle cx="8.2" cy="8.2" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>',
  down: '<path d="m6 9.5 6 6 6-6"/>', left: '<path d="m14.5 6-6 6 6 6"/>', right: '<path d="m9.5 6 6 6-6 6"/>', up: '<path d="m6 14.5 6-6 6 6"/>',
  more: '<circle cx="5.5" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18.5" cy="12" r=".9"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>', grid: '<path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z"/>', list: '<path d="M4 5h4v5H4zM4 14h4v5H4zM12 7.5h8M12 16.5h8"/>',
  journal: '<path d="M4 5.5h16V20H4zM4 10h16M8.5 3v4M15.5 3v4"/>', external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  image: '<path d="M3.5 5h17v14h-17z"/><circle cx="9" cy="10" r="1.7"/><path d="m20.5 16-5-4.5L7 19"/>', trash: '<path d="M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13"/>',
  edit: '<path d="M4 20h4L19.5 8.5l-4-4L4 16z"/>', dice: '<path d="M4.5 4.5h15v15h-15z"/><circle cx="9" cy="9" r=".9"/><circle cx="15" cy="15" r=".9"/><circle cx="12" cy="12" r=".9"/>',
  star: '<path d="m12 4 2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/>', ribbon: '<path d="M7 3.5h10V20l-5-3.700L7 20z"/>',
  compare: '<path d="M4 4h6.5v16H4zM13.5 4H20v16h-6.5z"/>', collection: '<path d="M4 8h16v12H4zM6.5 5h11M9 2.5h6"/>', play: '<path d="M7 4.5v15l12-7.5z"/>'
};
export const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
export const typeIcon = item => icon(isProduct(item) ? 'article' : item.type);
export const LOGO = '<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><path class="a" d="M7 9h7v21H7z"/><path class="b" d="M15.5 14h5v16h-5z"/><path class="a" d="m23.2 11.3 5.8-1.5 5 19-5.8 1.5z"/><path class="c" d="M4 31.5h32V34H4z"/></svg>';

// --- Couvertures ---------------------------------------------------------------
// Sans image : une couverture toilée unie, avec son titre. Teinte stable d'une ouverture à l'autre.
export function coverHtml(item) {
  const inner = item.img ? imageHtml(item) : isProduct(item) ? `<span class="blank">${icon('article')}</span>` : clothCover(item);
  return `<span class="cover ${isProduct(item) ? 'square' : ''} ${item.img ? '' : 'none'}">${inner}</span>`;
}
function clothCover(item) {
  let h = 0;
  for (const c of item.name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `<span class="cloth c${h % 6}"><b>${esc(item.name)}</b><small>${esc(item.creator || TYPES[item.type].label)}</small></span>`;
}
export const ribbon = item => ((isProduct(item) ? item.priority === 2 : item.priority > 0) ? `<span class="ribbon" title="${isProduct(item) ? 'Urgent' : 'Prioritaire'}"></span>` : '');

// --- Actions : un élément portant data-act déclenche actions[nom] ----------------
export const actions = {};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act]?.(el, e);
});

// Feuille affichée au-dessus des autres : la dernière ouverte.
let stack = [];
const topSheet = () => stack.filter(d => d.open).at(-1);

// --- Messages : dans la feuille ouverte si elle a une zone prévue, sinon en bas de l'écran ---
let toastTimer;
export function notify(message, { error = false } = {}) {
  const open = topSheet();
  const zone = open?.querySelector('[role="alert"], .sheet-message');
  if (!zone) { toast(message, { error }); return; }
  zone.textContent = message;
  zone.classList.toggle('error', error);
}
export function toast(message, { action, onAction, error = false } = {}) {
  const host = topSheet() || document.body;
  host.append($('toast')); // une feuille ouverte recouvre tout le reste
  $('toastText').textContent = message;
  $('toastAction').hidden = !action;
  $('toastAction').textContent = action || '';
  $('toastAction').onclick = () => { hideToast(); onAction?.(); };
  $('toast').classList.toggle('error', error);
  requestAnimationFrame(() => $('toast').classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 5000 : 4000);
}
const hideToast = () => $('toast').classList.remove('show');
export function reportError(error, fallback) {
  console.error(error);
  notify(error?.name === 'QuotaExceededError' ? error.message : `${fallback}${error?.message ? ` (${error.message})` : ''}`, { error: true });
}

// --- Feuilles --------------------------------------------------------------------
export function openSheet(id, html) {
  const d = $(id);
  if (html !== undefined) setHtml(d, html);
  if (!d.open) { stack = [...stack.filter(x => x !== d && x.open), d]; d.showModal(); document.activeElement?.blur(); }
  return d;
}
export const closeSheet = id => { if ($(id).open) $(id).close(); };
export const sheetHead = (title, right = '') => `<header class="sheet-head"><button type="button" class="icon-btn" data-act="closeSheet" aria-label="Fermer">${icon('close')}</button><strong class="sheet-title">${esc(title)}</strong><span class="sheet-right">${right}</span></header>`;
actions.closeSheet = el => el.closest('dialog').close();
document.querySelectorAll('dialog').forEach(d => {
  if (d.id === 'formSheet') return; // une saisie en cours ne se ferme que par « Annuler »
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  // Tirer l'en-tête vers le bas ferme la feuille.
  let from = null;
  d.addEventListener('pointerdown', e => { if (e.target.closest('.sheet-head') && !e.target.closest('button, a')) { from = e.clientY; d.setPointerCapture(e.pointerId); } });
  d.addEventListener('pointermove', e => { if (from !== null) d.style.transform = `translateY(${Math.max(0, e.clientY - from)}px)`; });
  const end = e => { if (from === null) return; const far = e.clientY - from > 90; from = null; d.style.transform = ''; if (far && e.type === 'pointerup') d.close(); };
  d.addEventListener('pointerup', end); d.addEventListener('pointercancel', end);
});
// Le clavier de l'iPhone recouvre la page sans la redimensionner : on réduit la feuille d'autant.
window.visualViewport?.addEventListener('resize', () => {
  const covered = window.innerHeight - visualViewport.height;
  const keyboard = visualViewport.scale === 1 && covered > 120 ? Math.round(covered) : 0;
  document.documentElement.style.setProperty('--keyboard', `${keyboard}px`);
  if (keyboard) document.activeElement?.closest?.('.sheet-scroll') && document.activeElement.scrollIntoView({ block: 'nearest' });
});

/** Menu d'actions. entries : [{ label, icon, danger, checked, run }] */
export function menu(title, entries) {
  openSheet('menuSheet', `<div class="menu"><p class="menu-title">${esc(title)}</p>${entries.map((e, i) => `<button type="button" class="menu-item ${e.danger ? 'danger' : ''}" data-act="menuItem" data-i="${i}">${icon(e.icon)}<span>${esc(e.label)}</span>${e.checked ? icon('check') : ''}</button>`).join('')}<button type="button" class="menu-item cancel" data-act="closeSheet">Annuler</button></div>`);
  actions.menuItem = el => { closeSheet('menuSheet'); entries[el.dataset.i].run(); };
}

// --- Gestes ------------------------------------------------------------------------
let swallow = false; // le toucher qui termine un geste ne doit pas aussi ouvrir la fiche
document.addEventListener('click', e => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
const endGesture = () => { swallow = true; setTimeout(() => { swallow = false; }, 350); };
const holdGesture = () => { swallow = true; for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, endGesture, { capture: true, once: true }); };

/** Appui prolongé et glissement latéral sur les fiches (éléments portant data-id). */
export function gestures(root, { onHold, onSwipe }) {
  let g = null;
  const stop = () => { if (!g) return; clearTimeout(g.timer); g.row?.classList.remove('dragging'); if (g.row) g.row.style.removeProperty('--dx'); g = null; };
  root.addEventListener('pointerdown', e => {
    stop();
    const el = e.target.closest('[data-id]');
    if (!el || e.button) return;
    g = { el, x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, row: null };
    g.timer = setTimeout(() => { if (!g || g.row) return; const { el: held } = g; stop(); holdGesture(); onHold(held.dataset.id); }, 480);
  });
  root.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.hypot(dx, dy) > 9) clearTimeout(g.timer);
    // Pas depuis le bord de l'écran : c'est le geste « retour » d'iOS.
    if (!g.row && g.el.matches('.row') && g.x > 24 && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.6) { g.row = g.el; g.row.classList.add('dragging'); try { root.setPointerCapture(g.id); } catch {} }
    if (g.row) { g.dx = Math.max(-120, Math.min(120, dx)); g.row.style.setProperty('--dx', `${g.dx}px`); g.row.dataset.side = g.dx > 0 ? 'right' : 'left'; g.row.classList.toggle('armed', Math.abs(g.dx) > 76); }
  });
  root.addEventListener('pointerup', e => {
    if (!g || e.pointerId !== g.id) return;
    const { row, dx } = g;
    stop();
    if (row) { row.classList.remove('armed'); endGesture(); if (Math.abs(dx) > 76) onSwipe(row.dataset.id, dx > 0 ? 'right' : 'left'); }
  });
  root.addEventListener('pointercancel', stop);
  root.addEventListener('contextmenu', e => { if (e.target.closest('[data-id]')) e.preventDefault(); });
}
