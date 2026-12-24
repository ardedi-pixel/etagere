// Saisie d'une fiche : ajout, modification, vérification d'une capture. Image et recadrage.
import { items, prefs, savePrefs, save, newId, imageBlob } from './store.js';
import { TYPES, isProduct, statusesFor, statusLabel, withStatus, withPrice, categoriesFor, extractUrl, normalizeUrl, normalizePrice, hostOf, parseSpecs, specsText, findDuplicate } from './model.js';
import { fold } from './recognize.js';
import { makeIllustration } from './images.js';
import { $, esc, icon, formatDate, notify, reportError, openSheet, closeSheet } from './ui.js';
import { canLookUp } from './lookup.js';
import { openCoverSearch } from './covers.js';

const context = {};
export const connect = fns => Object.assign(context, fns);
const MAX_FILE = 40 * 1024 * 1024;
export const isImageFile = f => (f.type || '').startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name || '');
export const tooBig = f => f.size > MAX_FILE;

let state = null; // fiche en cours de saisie, ou null
export const currentForm = () => state;
const input = { name: $('itemName'), creator: $('itemCreator'), price: $('itemPrice'), shop: $('itemShop'), url: $('itemUrl'), specs: $('itemSpecs'), notes: $('itemNotes') };
const KEYS = Object.keys(input);
KEYS.forEach(key => input[key].addEventListener('input', () => {
  input[key].dataset.touched = '1';
  $('formError').textContent = '';
  if (key === 'name' && state) state.dupConfirmed = false;
  if (key === 'url') renderUrlActions();
}));
input.url.addEventListener('blur', () => {
  const found = extractUrl(input.url.value);
  if (found && found !== input.url.value.trim()) input.url.value = found;
  renderUrlActions();
});
// Champ vide : « Coller ». Lien valide : « Ouvrir ».
function renderUrlActions() {
  const url = normalizeUrl(input.url.value);
  $('pasteUrl').hidden = Boolean(input.url.value.trim());
  $('openUrl').hidden = !url;
  if (url) $('openUrl').href = url; else $('openUrl').removeAttribute('href');
}

// --- Type, genre, statut ---------------------------------------------------------
const radio = (name, value, label, on, cls = '') => `<button type="button" role="radio" class="${cls}" data-${name}="${esc(value)}" aria-checked="${on}">${esc(label)}</button>`;
function setType(type, category) {
  const product = type === 'wishlist';
  if (state.type !== type && !statusesFor(product).includes(state.status)) state.status = 'todo';
  state.type = type;
  state.category = category || (categoriesFor(type, items()).some(c => c.value === state.category) ? state.category : '');
  state.dupConfirmed = false;
  $('typeSwitch').innerHTML = Object.entries(TYPES).map(([v, t]) => radio('type', v, t.label, v === type)).join('');
  document.querySelectorAll('#formScroll [data-for]').forEach(el => { el.hidden = (el.dataset.for === 'product') !== product; });
  $('creatorLabel').textContent = TYPES[type].creator;
  $('categoryLabel').textContent = product ? 'Catégorie' : 'Genre';
  $('newCategory').placeholder = product ? 'Nom de la catégorie' : 'Nom du genre';
  $('urlLabel').textContent = product ? 'Lien d’achat' : 'Lien';
  $('formStatus').innerHTML = statusesFor(product).map(s => radio('status', s, statusLabel(s, product), s === state.status)).join('');
  renderCategories();
  renderUrlHint();
  renderMedia();
}
function renderCategories() {
  const list = categoriesFor(state.type, items());
  if (state.category && !list.some(c => c.value === state.category)) list.push({ value: state.category, label: state.category });
  $('newCategoryRow').hidden = true;
  $('categoryChips').innerHTML = `${list.map(c => radio('cat', c.value, c.label, c.value === state.category, 'chip')).join('')}<button type="button" class="chip new" data-new>${icon('plus')}${state.type === 'wishlist' ? 'Nouvelle' : 'Nouveau'}</button>`;
  $('categoryChips').querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
$('typeSwitch').addEventListener('click', e => { const b = e.target.closest('[data-type]'); if (b) { state.typeTouched = true; setType(b.dataset.type); } });
$('formStatus').addEventListener('click', e => { const b = e.target.closest('[data-status]'); if (b) { state.status = b.dataset.status; setType(state.type, state.category); } });
$('categoryChips').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if ('new' in b.dataset) { $('newCategoryRow').hidden = false; $('newCategory').value = ''; $('newCategory').focus(); return; }
  state.catTouched = true;
  state.category = state.category === b.dataset.cat ? '' : b.dataset.cat; // un second toucher retire le genre
  $('categoryChips').querySelectorAll('[data-cat]').forEach(c => c.setAttribute('aria-checked', c.dataset.cat === state.category));
});
function addCategory() {
  const name = $('newCategory').value.trim().replace(/\s+/g, ' ');
  if (!name) return;
  const known = categoriesFor(state.type, items()).find(c => fold(c.label) === fold(name));
  state.category = known ? known.value : name;
  state.catTouched = true;
  renderCategories();
}
$('addCategory').addEventListener('click', addCategory);
$('newCategory').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCategory(); } });

function renderUrlHint() {
  const domain = state.proposal?.domain;
  $('urlHint').hidden = !(state.type === 'wishlist' && domain);
  $('urlHint').textContent = domain ? `Vu sur ${domain}. Le lien exact ne se lit pas dans une image : copie-le depuis la page (Partager, Copier), puis colle-le ici.` : '';
}

/**
 * mode : 'new' | 'edit' | 'import' (entry = capture en cours de vérification)
 */
export function openForm({ mode, item = null, type = 'film', category = '', entry = null }) {
  releaseImage();
  $('itemForm').reset();
  KEYS.forEach(k => { delete input[k].dataset.touched; });
  $('formError').textContent = '';
  for (const id of ['analysis', 'categoryHint', 'titleChipsWrap', 'urlSuggestion']) $(id).hidden = true;
  state = { mode, item, entry, type: '', category: '', status: item?.status || 'todo', source: null, imageChanged: false, removed: false, crop: null, typeTouched: false, catTouched: false, cropTouched: false, dupConfirmed: false, proposal: null };
  setCropping(false);
  $('formTitle').textContent = mode === 'edit' ? 'Modifier' : mode === 'import' ? 'Vérifier' : 'Ajouter';
  $('skipButton').hidden = mode !== 'import';
  $('chooseCaptures').hidden = mode !== 'new';
  $('pasteName').hidden = mode !== 'import';
  $('statusField').hidden = mode === 'edit'; // se change sur la fiche elle-même
  setType(item?.type || type, item ? item.category : category);
  if (item) {
    for (const k of ['name', 'creator', 'price', 'shop', 'url', 'notes']) input[k].value = item[k] || '';
    input.specs.value = specsText(item.specs);
  }
  renderUrlActions();
  if (mode === 'import') context.showEntry(entry);
  else if (item?.img) { const mine = state; imageBlob(item).then(blob => { if (state === mine && !mine.imageChanged && !mine.removed) setImage(blob, false); }).catch(() => {}); }
  openSheet('formSheet');
  $('formScroll').scrollTop = 0;
  // Sur iPhone, ne pas ouvrir le clavier d'office : il masquerait l'import et l'aperçu.
  if (mode === 'new' && matchMedia('(hover: hover)').matches) input.name.focus();
}

// Prérempli d'après une capture ou un catalogue, sans jamais remplacer ce que l'utilisateur a saisi.
export function applyProposal(p) {
  state.proposal = p;
  if (!state.typeTouched) setType(p.type, p.category === p.type ? '' : p.category);
  else if (!state.catTouched && p.type === state.type && p.category !== p.type) { state.category = p.category; renderCategories(); }
  for (const k of ['name', 'creator', 'price', 'shop']) if (p[k] && !input[k].dataset.touched) input[k].value = p[k];
  $('categoryHint').hidden = state.typeTouched || !p.reasons;
  $('categoryHint').textContent = p.reasons ? `D’après la capture : ${p.reasons}.` : '';
  if (p.visibleUrl && !input.url.value) { $('urlSuggestionText').textContent = p.visibleUrl; $('urlSuggestion').hidden = false; }
  renderTitleChips();
  renderUrlHint();
}
export function setStatusLine(text, done) {
  $('analysis').hidden = !text;
  $('analysisStatusText').textContent = text;
  $('analysis').classList.toggle('done', done);
}
// Le titre retenu est déjà dans le champ : ne proposer que les autres textes.
function renderTitleChips() {
  const now = fold(input.name.value.trim()), others = (state.proposal?.titles || []).filter(t => fold(t) !== now).slice(0, 5);
  $('titleChips').innerHTML = others.map(t => `<button type="button" class="chip" data-title="${esc(t)}">${esc(t)}</button>`).join('');
  $('titleChipsWrap').hidden = !others.length;
}
$('titleChips').addEventListener('click', e => {
  const chip = e.target.closest('[data-title]');
  if (!chip) return;
  input.name.value = chip.dataset.title;
  input.name.dispatchEvent(new Event('input'));
  renderTitleChips();
});
$('useUrlSuggestion').addEventListener('click', () => { input.url.value = $('urlSuggestionText').textContent; input.url.dispatchEvent(new Event('input')); $('urlSuggestion').hidden = true; });

// --- Image -----------------------------------------------------------------------------
function releaseImage() { if (state?.source) URL.revokeObjectURL(state.source); }
export function setImage(blob, isNew = true) {
  releaseImage();
  Object.assign(state, { source: blob ? URL.createObjectURL(blob) : null, crop: null, imageChanged: Boolean(blob) && isNew, removed: !blob });
  if (blob) $('mediaImg').src = state.source; else $('mediaImg').removeAttribute('src');
  setCropping(false);
  renderMedia();
}
function renderMedia() {
  const has = Boolean(state.source);
  $('mediaStage').hidden = !has;
  for (const id of ['cropButton', 'removeImage']) $(id).hidden = !has;
  $('cropReset').hidden = !state.crop;
  $('findCover').hidden = !canLookUp(state.type) || cropping;
  $('findCover').textContent = has ? 'Autre affiche' : 'Chercher une affiche';
  $('changeImage').textContent = has ? 'Changer' : 'Choisir une image';
}
$('imageInput').addEventListener('change', e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !state) return;
  if (!isImageFile(file)) { notify('Choisis un fichier image.', { error: true }); return; }
  if (tooBig(file)) { notify('Image trop lourde (40 Mo max).', { error: true }); return; }
  setImage(file);
  state.cropTouched = true; // le cadrage proposé pour la capture ne s'applique plus
});
$('removeImage').addEventListener('click', () => { setImage(null); state.cropTouched = true; });
$('findCover').addEventListener('click', () => {
  if (!input.name.value.trim()) { notify('Écris d’abord le titre.', { error: true }); input.name.focus(); return; }
  openCoverSearch({ type: state.type, title: input.name.value.trim(), creator: input.creator.value.trim() }, (blob, match) => {
    setImage(blob);
    state.cropTouched = true;
    if (match.creator && !input.creator.value) { input.creator.value = match.creator; input.creator.dataset.touched = '1'; }
    if (match.category && !state.category) { state.category = match.category; renderCategories(); }
  });
});

// --- Recadrage ----------------------------------------------------------------------------
let cropping = false, drag = null;
function setCropping(on) {
  cropping = on;
  $('mediaStage').classList.toggle('cropping', on);
  $('cropButton').textContent = on ? 'Terminer' : 'Recadrer';
  $('cropHelp').hidden = !on;
  if (on && !state.crop) state.crop = { x: .06, y: .06, w: .88, h: .88 };
  if (!on && state.crop?.w > .985 && state.crop.h > .985) state.crop = null;
  drawCrop();
}
function drawCrop() {
  const c = state.crop;
  $('cropBox').hidden = !c;
  if (c) Object.assign($('cropBox').style, { left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` });
  renderMedia();
}
// Cadrage proposé automatiquement (modifiable, jamais imposé).
export function proposeCrop(crop, forced = false) { if (!crop || ((state.cropTouched || state.removed) && !forced)) return; state.crop = { ...crop }; drawCrop(); }
$('cropButton').addEventListener('click', () => { state.cropTouched = true; setCropping(!cropping); });
$('cropReset').addEventListener('click', () => { state.crop = null; state.cropTouched = true; setCropping(false); });
const stage = $('mediaStage'), clamp01 = v => Math.min(1, Math.max(0, v));
const pointIn = (e, r) => ({ x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) });
stage.addEventListener('pointerdown', e => {
  if (!cropping) return;
  const rect = stage.getBoundingClientRect(), start = pointIn(e, rect);
  const mode = e.target.dataset.handle || (e.target === $('cropBox') ? 'move' : 'draw');
  drag = { mode, start, rect, id: e.pointerId, orig: { ...(state.crop || { x: 0, y: 0, w: 1, h: 1 }) } };
  if (mode === 'draw') state.crop = { ...start, w: .001, h: .001 };
  try { stage.setPointerCapture(e.pointerId); } catch {}
  e.preventDefault();
  drawCrop();
});
stage.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const p = pointIn(e, drag.rect), o = drag.orig, s = drag.start, min = .05;
  if (drag.mode === 'draw') state.crop = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
  else if (drag.mode === 'move') state.crop = { ...o, x: Math.min(1 - o.w, Math.max(0, o.x + p.x - s.x)), y: Math.min(1 - o.h, Math.max(0, o.y + p.y - s.y)) };
  else {
    let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
    if (drag.mode.includes('w')) x0 = Math.min(p.x, x1 - min);
    if (drag.mode.includes('e')) x1 = Math.max(p.x, x0 + min);
    if (drag.mode.includes('n')) y0 = Math.min(p.y, y1 - min);
    if (drag.mode.includes('s')) y1 = Math.max(p.y, y0 + min);
    state.crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  drawCrop();
  e.preventDefault();
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.mode === 'draw' && (state.crop.w < .04 || state.crop.h < .04)) state.crop = drag.orig;
  drag = null;
  drawCrop();
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

// --- Coller ----------------------------------------------------------------------------------
document.querySelectorAll('[data-paste]').forEach(btn => btn.addEventListener('click', async () => {
  const field = $(btn.dataset.paste);
  let text = '';
  try { text = (await navigator.clipboard.readText()).trim(); }
  catch { field.focus(); notify('Appuie longuement dans le champ, puis « Coller ».'); return; }
  const value = field === input.url ? extractUrl(text) || normalizeUrl(text) : text.split('\n')[0].trim().slice(0, 200);
  if (!value) { notify(field === input.url ? 'Aucun lien n’a été copié.' : 'Aucun texte n’a été copié.', { error: true }); return; }
  field.value = value;
  field.dispatchEvent(new Event('input'));
}));

// --- Enregistrement -----------------------------------------------------------------------------
$('itemForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (e.submitter && e.submitter !== $('saveButton')) return;
  const f = state;
  if (!f || f.saving) return;
  $('formError').textContent = '';
  const name = input.name.value.trim().replace(/\s+/g, ' '), url = normalizeUrl(input.url.value), product = f.type === 'wishlist';
  if (!name) { notify('Il manque le titre.', { error: true }); input.name.focus(); return; }
  if (url === null) { notify('Ce lien n’est pas valide (exemple : https://site.com/article).', { error: true }); input.url.focus(); return; }
  let next = {
    progress: {}, collections: [], history: [], prices: [], specs: [], ...f.item, id: f.item?.id || newId(), createdAt: f.item?.createdAt || Date.now(),
    type: f.type, category: f.category, name, url, creator: input.creator.value, shop: input.shop.value, notes: input.notes.value, specs: parseSpecs(input.specs.value)
  };
  if (!f.item) next = withStatus({ ...next, status: 'todo', priority: product ? 1 : 0 }, f.status);
  if (product) next = withPrice(next, normalizePrice(input.price.value));
  // Doublon probable : prévenir une fois, sauf si seul le reste de la fiche a changé.
  const dup = !f.dupConfirmed && f.item?.name !== name && findDuplicate(next, items());
  if (dup) {
    f.dupConfirmed = true;
    notify(`« ${dup.name} » est déjà dans ta ${isProduct(dup) ? 'wishlist' : 'watchlist'} depuis le ${formatDate(dup.createdAt)}. Touche encore « Enregistrer » pour l’ajouter quand même.`, { error: true });
    return;
  }
  f.saving = true;
  $('saveButton').disabled = true;
  try {
    if (cropping) setCropping(false);
    let image; // absente : ne pas toucher à l'image enregistrée
    if (f.removed && f.item?.img) image = null;
    else if (f.source && (f.imageChanged || f.crop)) {
      const img = $('mediaImg');
      if (!img.complete || !img.naturalWidth) await img.decode();
      image = await makeIllustration(img, f.crop);
    }
    const saved = await save(next, image);
    if (f.mode !== 'edit') reveal(saved);
    close();
    context.saved(saved, f);
  } catch (error) { reportError(error, 'Enregistrement impossible.'); }
  finally { f.saving = false; $('saveButton').disabled = false; }
});
// Nouvelle fiche : s'assurer que les filtres de sa liste ne la cachent pas.
export function reveal(item) {
  const f = prefs[isProduct(item) ? 'wishlist' : 'watchlist'];
  Object.assign(f, { category: '', collection: '', starred: false });
  if (f.type && f.type !== 'all' && f.type !== item.type) f.type = 'all';
  if (f.status !== 'all' && f.status !== item.status) f.status = item.status;
  savePrefs();
}

function close() {
  releaseImage();
  state = null;
  $('mediaImg').removeAttribute('src');
  closeSheet('formSheet');
}
const cancel = () => { const f = state; close(); context.cancelled(f); };
$('cancelForm').addEventListener('click', cancel);
$('formSheet').addEventListener('cancel', e => { e.preventDefault(); cancel(); });
$('skipButton').addEventListener('click', () => { const f = state; close(); context.skipped(f); });

// --- Brouillon : ce qu'il faut pour retrouver la saisie si iOS ferme l'app --------------------------
export function draftOf() {
  if (!state) return null;
  const touched = KEYS.filter(k => input[k].dataset.touched);
  if (state.mode !== 'import' && !touched.length && !state.typeTouched && !state.catTouched) return null;
  const { mode, type, category, status, typeTouched, catTouched, cropTouched, crop } = state;
  return { mode, type, category, status, typeTouched, catTouched, cropTouched, crop, id: state.item?.id || null, fields: Object.fromEntries(touched.map(k => [k, input[k].value])) };
}
/** Remet ce que l'utilisateur avait saisi ; la lecture des captures n'y touchera pas. */
export function restoreDraft(d) {
  for (const [k, value] of Object.entries(d.fields)) if (input[k]) { input[k].value = value; input[k].dataset.touched = '1'; }
  if (d.typeTouched || d.catTouched) { state.typeTouched = d.typeTouched; state.catTouched = d.catTouched; setType(d.type, d.category); }
  if (d.cropTouched) { state.cropTouched = true; if (d.crop) proposeCrop(d.crop, true); else { state.crop = null; drawCrop(); } }
  if (d.status) { state.status = d.status; setType(state.type, state.category); }
  renderUrlActions();
}
