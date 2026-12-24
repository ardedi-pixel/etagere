// Import de captures : lecture en arrière-plan, propositions, vérification seulement quand c'est nécessaire.
import { items, prefs, save, newId, byId } from './store.js';
import { TYPES, categoryName, withPrice, findDuplicate, sanitizeItem } from './model.js';
import { loadImage, drawToCanvas, makeIllustration } from './images.js';
import { analyze } from './recognize.js';
import { readText, warmUp } from './ocr.js';
import { suggestCrop } from './crop.js';
import { identify, fetchCover } from './lookup.js';
import { saveDraft, saveDraftFiles, loadDraftFiles, takeDraft, clearDraft, dropDraftText } from './draft.js';
import { openForm, currentForm, applyProposal, setStatusLine, setImage, proposeCrop, draftOf, restoreDraft, isImageFile, tooBig, reveal } from './form.js';
import { $, esc, icon, plural, actions, notify, openSheet, closeSheet, reportError } from './ui.js';

const context = {};
export const connect = fns => Object.assign(context, fns);
let queue = [], space = 'watchlist', total = 0, running = false, saving = false;

$('chooseCaptures').addEventListener('click', () => { warmUp(); $('captureInput').click(); });
$('captureInput').addEventListener('change', e => {
  const files = [...(e.target.files || [])], images = files.filter(isImageFile), usable = images.filter(f => !tooBig(f));
  e.target.value = '';
  if (!files.length) return;
  if (!usable.length) { notify(images.length ? 'Image trop lourde (40 Mo max).' : 'Choisis des fichiers image.', { error: true }); return; }
  start(usable);
});

const newEntry = (file, index) => ({ file, index, url: URL.createObjectURL(file), proposal: null, error: '', progress: '', crop: null, cover: null });
const waiting = e => !e.proposal && !e.error;
function start(files) {
  const typed = draftOf(), f = currentForm(); // ce qui est déjà saisi vaut pour une capture unique
  space = f?.type === 'wishlist' || (!f && prefs.tab === 'wishlist') ? 'wishlist' : 'watchlist';
  queue = files.map(newEntry);
  total = files.length;
  if (total === 1) { openEntry(queue[0]); if (typed) restoreDraft({ ...typed, cropTouched: false }); }
  else { closeSheet('formSheet'); renderQueue(true); }
  saveDraftFiles(files);
  readAll();
}
const openEntry = entry => openForm({ mode: 'import', entry, type: space === 'wishlist' ? 'wishlist' : 'film' });

// --- Lecture --------------------------------------------------------------------------
async function readAll() {
  if (running) return;
  running = true;
  try {
    for (let entry; (entry = queue.find(waiting));) {
      const update = () => { if (currentForm()?.entry === entry) showEntry(entry, true); renderQueue(); };
      try {
        const img = await loadImage(entry.file);
        entry.crop = cropFor(img);
        update();
        const ocr = await readText(img, ({ status, progress }) => {
          entry.progress = status === 'recognizing text' ? `Lecture du texte… ${Math.round(progress * 100)} %` : 'Préparation de la lecture…';
          if (currentForm()?.entry === entry) setStatusLine(entry.progress, false);
        });
        entry.proposal = toProposal(analyze(ocr, { space }));
        if (prefs.online && entry.proposal.text) { entry.checking = true; update(); await confirmOnline(entry); entry.checking = false; }
      } catch (error) { console.error(error); entry.error = error?.message || 'lecture impossible'; }
      update();
    }
  } finally { running = false; }
}
function cropFor(img) {
  try {
    const canvas = drawToCanvas(img, null, 400), crop = suggestCrop(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
    canvas.width = canvas.height = 0;
    return crop;
  } catch { return null; } // simple confort : jamais bloquant
}
const toProposal = a => ({
  type: a.type, category: a.category, name: a.title, creator: a.creator, price: a.price, shop: a.type === 'wishlist' ? a.domain : '',
  domain: a.domain, visibleUrl: a.visibleUrl, titles: a.titleCandidates, isbn: a.isbn, text: a.textFound, reasons: a.categoryReasons.slice(0, 3).join(', '),
  // Lecture nette et plusieurs indices concordants sur le type.
  sure: Boolean(a.title) && a.titleConfidence >= 80 && a.confidence === 'forte', source: ''
});
// Catalogue en ligne (si autorisé) : confirme le titre, corrige les lettres mal lues, apporte l'affiche.
async function confirmOnline(entry) {
  const p = entry.proposal;
  try {
    const match = await identify(p.isbn ? 'book' : p.type, { title: p.name, creator: p.creator, isbn: p.isbn });
    if (!match) return;
    Object.assign(p, { type: p.isbn ? 'book' : p.type, name: p.isbn || p.name !== match.title ? match.title : p.name, creator: p.creator || match.creator, sure: true, source: match.source });
    if (match.category && p.category === p.type) p.category = match.category;
    if (match.cover) entry.cover = await fetchCover(match.cover);
  } catch (error) { console.warn('Recherche en ligne', error); } // la proposition lue sur la capture reste valable
}

// --- Une capture dans le formulaire -----------------------------------------------------------
function showEntry(entry, update = false) {
  if (!update || (entry.cover && !entry.coverShown && !currentForm().cropTouched)) { setImage(entry.cover || entry.file); entry.coverShown = Boolean(entry.cover); }
  if (!entry.cover) proposeCrop(entry.crop);
  const p = entry.proposal;
  if (entry.error) setStatusLine(`La lecture a échoué (${entry.error}). Saisis le titre à la main.`, true);
  else if (!p) setStatusLine(entry.progress || 'Lecture du texte…', false);
  else {
    applyProposal(p);
    setStatusLine(entry.checking ? 'Recherche dans le catalogue…' : p.source ? `Identifié sur ${p.source}.` : !p.text ? 'Aucun texte lisible sur cette capture. Saisis le titre à la main.' : p.name ? 'Prérempli d’après le texte lu. Vérifie avant d’enregistrer.' : 'Pas de titre évident. Choisis un texte lu ci-dessous, ou saisis-le.', !entry.checking);
  }
}

// --- Plusieurs captures : liste à valider ---------------------------------------------------------
function draftItem(entry) {
  const p = entry.proposal;
  const item = sanitizeItem({ id: newId(), type: p.type, category: p.category, name: p.name, creator: p.creator, shop: p.shop, createdAt: Date.now() });
  return item && p.price ? withPrice(item, p.price) : item;
}
function verdict(entry) {
  if (entry.error) return { label: 'Lecture impossible', act: true };
  if (!entry.proposal || entry.checking) return { label: entry.checking ? 'Identification…' : 'Lecture…', busy: true };
  const item = draftItem(entry);
  if (!item) return { label: 'Titre à saisir', act: true };
  const dup = findDuplicate(item, items()) || queue.slice(0, queue.indexOf(entry)).some(e => e.proposal?.name && findDuplicate(item, [draftItem(e)].filter(Boolean)));
  if (dup) return { label: 'Déjà dans ta collection', act: true };
  return entry.proposal.sure ? { label: entry.proposal.source ? `Identifié sur ${entry.proposal.source}` : 'Prêt', ready: true } : { label: 'À vérifier', act: true };
}
function renderQueue(open = false) {
  if (!open && !$('queueSheet').open) return;
  const rows = queue.map(e => ({ e, v: verdict(e) })), ready = rows.filter(r => r.v.ready).length, busy = rows.some(r => r.v.busy);
  openSheet('queueSheet', `<div class="sheet-form"><header class="sheet-head"><button type="button" class="text-btn" data-act="dropQueue">Annuler</button><strong class="sheet-title">${plural(queue.length, 'capture')}</strong><span class="sheet-right"></span></header><p class="form-error" role="alert"></p>
    <div class="sheet-scroll"><div class="queue">${rows.map(({ e, v }) => `<button type="button" class="queue-row" data-act="openCapture" data-i="${e.index}"><span class="thumb"><img src="${e.url}" alt=""></span><span class="card-text"><span class="card-title">${esc(e.proposal?.name || (v.busy ? 'Capture en cours de lecture' : 'Sans titre'))}</span>${e.proposal?.name ? `<span class="card-sub">${esc([TYPES[e.proposal.type].label, e.proposal.category !== e.proposal.type && categoryName(e.proposal.category), e.proposal.price].filter(Boolean).join(', '))}</span>` : ''}<span class="verdict ${v.ready ? 'ready' : v.act ? 'act' : ''}">${v.busy ? '<span class="spinner"></span>' : v.ready ? icon('check') : ''}${esc(v.label)}</span></span>${icon('right')}</button>`).join('')}</div></div>
    <footer class="sheet-foot"><button type="button" class="primary-btn wide" data-act="saveReady" ${ready && !saving ? '' : 'disabled'}>${ready ? `Enregistrer ${ready > 1 ? `les ${ready} fiches prêtes` : 'la fiche prête'}` : busy ? 'Lecture en cours…' : 'Vérifie les captures ci-dessus'}</button></footer></div>`);
}
const drop = entries => { entries.forEach(e => URL.revokeObjectURL(e.url)); queue = queue.filter(e => !entries.includes(e)); };
// Suite logique après chaque capture traitée : la liste s'il en reste, sinon terminé.
function next() {
  if (queue.length) { renderQueue(true); return; }
  closeSheet('queueSheet');
  clearDraft();
  context.render();
}
actions.openCapture = el => openEntry(queue.find(e => e.index === Number(el.dataset.i)));
let sure = false;
actions.dropQueue = el => {
  if (queue.length > 1 && !sure) { sure = true; el.textContent = 'Tout ignorer ?'; setTimeout(() => { sure = false; if (el.isConnected) el.textContent = 'Annuler'; }, 3000); return; }
  sure = false; drop(queue); next();
};
actions.saveReady = async () => {
  saving = true;
  const ready = queue.filter(e => verdict(e).ready);
  renderQueue();
  try {
    let last;
    for (const e of ready) {
      const image = await makeIllustration(await loadImage(e.cover || e.file), e.cover ? null : e.crop);
      last = await save(draftItem(e), image);
      drop([e]);
    }
    if (last) { reveal(last); context.arrived(last, !queue.length); }
  } catch (error) { reportError(error, 'Enregistrement impossible.'); saving = false; return; }
  saving = false;
  next();
};
$('queueSheet').addEventListener('cancel', e => e.preventDefault());

// --- Réponses du formulaire --------------------------------------------------------------------------
export const formEvents = {
  showEntry: entry => showEntry(entry),
  saved(item, f) { if (f.entry) { drop([f.entry]); next(); } else clearDraft(); context.arrived(item, !queue.length, f.mode); },
  cancelled(f) { if (f.entry) { if (total === 1) drop([f.entry]); next(); } else clearDraft(); },
  skipped(f) { drop([f.entry]); next(); }
};

// --- Brouillon : écrit quand l'app passe en arrière-plan, repris si iOS l'a fermée entre-temps ---------
function writeDraft() {
  const form = draftOf();
  if (!form && !queue.length) return;
  saveDraft({ form, current: currentForm()?.entry?.index ?? null, left: queue.map(e => e.index), total, space });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) writeDraft(); else dropDraftText(); });
window.addEventListener('pagehide', writeDraft);

export async function resumeDraft() {
  const d = takeDraft();
  if (!d?.left) { clearDraft(); return; }
  if (d.left.length) {
    const files = await loadDraftFiles();
    if (files.length !== d.total || currentForm()) return;
    total = d.total; space = d.space;
    queue = d.left.map(i => newEntry(files[i], i));
    if (total > 1) renderQueue(true);
    const entry = queue.find(e => e.index === d.current);
    if (entry) { openEntry(entry); if (d.form) restoreDraft(d.form); }
    readAll();
  } else if (d.form) {
    const item = d.form.mode === 'edit' ? byId(d.form.id) : null;
    if (d.form.mode === 'edit' && !item) return;
    openForm({ mode: d.form.mode, item, type: d.form.type, category: d.form.category });
    restoreDraft(d.form);
  }
}
