// Comparaison d'articles, uniquement d'après ce qui est renseigné dans les fiches.
import { euros, shopOf, PRIORITIES } from './model.js';
import { esc, openSheet, sheetHead, coverHtml } from './ui.js';

export function compare(list) {
  const prices = list.map(i => euros(i.price)), best = Math.min(...prices.filter(p => p !== null));
  const keys = [...new Map(list.flatMap(i => i.specs.map(s => [s.k.toLowerCase(), s.k]))).entries()];
  const row = (label, cells) => `<tr><th scope="row" colspan="${list.length}">${esc(label)}</th></tr><tr>${cells.join('')}</tr>`;
  const cell = v => `<td>${v ? esc(v) : '<span class="none">Non renseigné</span>'}</td>`;
  openSheet('compareSheet', `${sheetHead('Comparer')}<div class="sheet-scroll"><table class="compare n${list.length}"><thead><tr>${list.map(i => `<th scope="col">${coverHtml(i)}<span>${esc(i.name)}</span></th>`).join('')}</tr></thead><tbody>
    ${row('Prix', list.map((i, n) => `<td class="${prices[n] !== null && prices[n] === best && list.length > 1 ? 'best' : ''}">${i.price ? esc(i.price) : '<span class="none">Non renseigné</span>'}</td>`))}
    ${row('Boutique', list.map(i => cell(shopOf(i))))}
    ${row('Priorité', list.map(i => cell(PRIORITIES.find(p => p.value === i.priority)?.label)))}
    ${keys.map(([k, label]) => row(label, list.map(i => cell(i.specs.find(s => s.k.toLowerCase() === k)?.v)))).join('')}
  </tbody></table>${keys.length ? '' : '<p class="hint center">Ajoute des caractéristiques dans les fiches (Modifier) pour les comparer ici.</p>'}</div>`);
}
