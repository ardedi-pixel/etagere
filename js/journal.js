// Journal : calendrier des lectures, visionnages et achats, d'après les dates des fiches.
import { items } from './store.js';
import { isProduct, isoDay } from './model.js';
import { esc, icon, actions, openSheet, sheetHead, coverHtml, formatDate, plural } from './ui.js';

const context = {};
export const connect = fns => Object.assign(context, fns);
let month = null, picked = '';
const LABEL = { start: 'Commencé', end: 'Terminé', drop: 'Abandonné' };

actions.openJournal = () => { month = isoDay().slice(0, 7); picked = ''; render(); };
actions.shiftMonth = el => { const [y, m] = month.split('-').map(Number); month = isoDay(new Date(y, m - 1 + Number(el.dataset.by), 1)).slice(0, 7); picked = ''; render(); };
actions.pickDay = el => { picked = picked === el.dataset.value ? '' : el.dataset.value; render(); };
actions.openEntry = el => context.open(el.dataset.id);

function render() {
  const [y, m] = month.split('-').map(Number), first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate(), offset = (first.getDay() + 6) % 7;
  const events = items().flatMap(item => item.history.filter(h => h.date.startsWith(month)).map(h => ({ ...h, item }))).sort((a, b) => b.date.localeCompare(a.date));
  const on = d => events.filter(e => e.date === d);
  const cells = Array.from({ length: days }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`, list = on(date);
    return `<button type="button" class="day ${date === isoDay() ? 'today' : ''}" data-act="pickDay" data-value="${date}" aria-pressed="${picked === date}" ${list.length ? '' : 'disabled'} aria-label="${formatDate(date)}${list.length ? `, ${plural(list.length, 'événement')}` : ''}"><span>${i + 1}</span>${list.length ? coverHtml(list[0].item) : ''}${list.length > 1 ? `<b>${list.length}</b>` : ''}</button>`;
  });
  const shown = picked ? on(picked) : events;
  openSheet('journalSheet', `${sheetHead('Journal')}<div class="sheet-scroll">
    <div class="month"><button type="button" class="icon-btn" data-act="shiftMonth" data-by="-1" aria-label="Mois précédent">${icon('left')}</button><h2>${first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</h2><button type="button" class="icon-btn" data-act="shiftMonth" data-by="1" aria-label="Mois suivant" ${month >= isoDay().slice(0, 7) ? 'disabled' : ''}>${icon('right')}</button></div>
    <div class="calendar">${['lu', 'ma', 'me', 'je', 've', 'sa', 'di'].map(d => `<small>${d}</small>`).join('')}${'<i></i>'.repeat(offset)}${cells.join('')}</div>
    ${shown.length ? `<div class="entries">${shown.map(e => `<button type="button" class="entry" data-act="openEntry" data-id="${esc(e.item.id)}">${coverHtml(e.item)}<span class="card-text"><span class="card-title">${esc(e.item.name)}</span><span class="card-sub">${isProduct(e.item) ? 'Acheté' : LABEL[e.event]} le ${formatDate(e.date)}</span></span></button>`).join('')}</div>` : '<p class="hint center">Aucune date ce mois-ci. Elles s’ajoutent quand tu commences ou termines une fiche.</p>'}
  </div>`);
}
