// #841: components.ts says « every value is escaped », and the views count on it for the names of
// rooms and modules (a name typed in the plan, a name read from the dataset). Each text field of
// each component is given a hostile name and must come out as text: the same markup as with a
// plain name, the value escaped where the plain one was, and no element of its own (no `<img`).
// Seen red by removing each `esc()` of components.ts in turn (PR of #841).
import { describe, expect, it } from 'vitest';
import { escapeHtml } from './charts';
import { alert, alertHtml, attrs, card, chip, comparison, formMsg, gauge, howDetails, legend, list, listRow, nowPanel, periodBar, radioField, seg, stateBlock, statusLine, switchField, tile } from './components';

const HOSTILE = `<img src=x onerror="alert(1)">'&`;
const PLAIN = 'Salon du bas';

/** The tag names of an HTML string, in order (what a parser would make elements of). */
const tags = (html: string) => [...html.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map((m) => m[0]);

/**
 * `render(value)` with a hostile name gives the markup of a plain name, the value escaped in its
 * place: no element, no attribute and no text of its own.
 */
function staysText(what: string, render: (v: string) => string) {
  const plain = render(PLAIN);
  const hostile = render(HOSTILE);
  expect(plain, `${what} : le nom ordinaire n'est pas écrit`).toContain(PLAIN);
  expect(hostile, `${what} : le nom est devenu du HTML`).not.toMatch(/<img/i);
  expect(tags(hostile), `${what} : des éléments en plus`).toEqual(tags(plain));
  expect(hostile, `${what} : le nom n'est pas échappé à sa place`).toBe(plain.replaceAll(PLAIN, escapeHtml(HOSTILE)));
}

describe('#841 : un nom hostile reste du texte dans chaque composant', () => {
  it('le motif de la garde voit une balise, et l’échappement la défait', () => {
    expect(tags(HOSTILE)).toEqual(['<img']);
    expect(tags(escapeHtml(HOSTILE))).toEqual([]);
  });

  it('card : titre, sous-titre, étiquette, identifiant', () => {
    staysText('card.title', (v) => card({ title: v, body: '<p>x</p>' }));
    staysText('card.sub', (v) => card({ title: 'T', sub: v, body: '' }));
    staysText('card.tag', (v) => card({ title: 'T', tag: v, body: '' }));
    staysText('card.id', (v) => card({ title: 'T', id: v, body: '' }));
    staysText('howDetails', (v) => howDetails(v, '<p>x</p>'));
  });

  it('tile, comparison, gauge', () => {
    staysText('tile.label', (v) => tile({ label: v, value: '12 kWh' }));
    staysText('tile.value', (v) => tile({ label: 'L', value: v }));
    staysText('tile.id', (v) => tile({ label: 'L', value: '1', id: v }));
    staysText('comparison.vs', (v) => comparison(-16, v));
    staysText('comparison.none', (v) => comparison(null, 'x', { none: v }));
    staysText('gauge.label', (v) => gauge({ label: v, value: 1, max: 2 }));
    staysText('gauge.scale', (v) => gauge({ label: 'g', value: 1, max: 2, scale: [v, 'fin'] }));
    staysText('gauge.color', (v) => gauge({ label: 'g', value: 1, max: 2, color: v }));
  });

  it('listRow et list : une pièce dans une liste', () => {
    staysText('listRow.title', (v) => listRow({ title: v }));
    staysText('listRow.sub', (v) => listRow({ title: 'T', sub: v }));
    staysText('listRow.value', (v) => listRow({ title: 'T', value: v }));
    staysText('listRow.href', (v) => listRow({ title: 'T', href: `#piece-${v}` }));
    staysText('listRow.attrs', (v) => listRow({ title: 'T', attrs: { 'data-room': v } }));
    staysText('listRow.color', (v) => listRow({ title: 'T', color: v, share: 40 }));
    staysText('list.label', (v) => list([{ title: 'T' }], v));
  });

  it('commandes : seg, chip, switchField, radioField, formMsg, periodBar', () => {
    staysText('seg.label', (v) => seg('x', 'a', [['a', 'A']], v));
    staysText('seg.option', (v) => seg('x', 'a', [['a', v]], 'L'));
    staysText('chip.label', (v) => chip(v, true));
    staysText('chip.attrs', (v) => chip('c', false, { 'aria-label': v }));
    staysText('chip.swatch', (v) => chip('c', false, {}, v));
    staysText('switchField.label', (v) => switchField(v, true));
    staysText('switchField.sub', (v) => switchField('s', false, {}, { sub: v }));
    staysText('switchField.swatch', (v) => switchField('s', false, {}, { swatch: v }));
    staysText('radioField.label', (v) => radioField(v, false));
    staysText('formMsg', (v) => formMsg(v));
    staysText('periodBar.scope', (v) => periodBar({ screen: 'accueil', value: 'month', options: [['month', 'Mois']], scope: v }));
    staysText('periodBar.summary', (v) => periodBar({ screen: 'accueil', value: 'month', options: [['month', 'Mois']], more: { summary: v, body: '' } }));
    staysText('periodBar.value', (v) => periodBar({ screen: 'accueil', value: v, options: [[v, 'Mois']] }));
    // the screen is one of four names (PeriodScreen): escaped all the same, should a caller widen it
    staysText('periodBar.screen', (v) => periodBar({ screen: v as 'accueil', value: 'month', options: [['month', 'Mois']] }));
    staysText('attrs', (v) => `<b${attrs({ title: v })}></b>`);
  });

  it('messages et états : alert, statusLine, stateBlock', () => {
    staysText('alert.title', (v) => alert('warn', v));
    staysText('alert.text', (v) => alert('bad', 'T', v));
    staysText('alertHtml.title', (v) => alertHtml('info', '<p>x</p>', {}, v));
    staysText('alertHtml.attrs', (v) => alertHtml('good', 'x', { id: v }));
    staysText('statusLine', (v) => statusLine(v));
    staysText('statusLine.cls', (v) => statusLine('x', v));
    for (const kind of ['empty', 'loading', 'error', 'offline'] as const) staysText(`stateBlock(${kind})`, (v) => stateBlock(kind, v));
  });

  it('nowPanel et legend : une pièce et sa légende', () => {
    staysText('nowPanel.fact', (v) => nowPanel({ temp: 19.5, facts: [[v, '19,0 °C']] }));
    staysText('nowPanel.value', (v) => nowPanel({ temp: null, facts: [['Consigne', v]] }));
    staysText('legend.label', (v) => legend([{ label: v, color: '--series-measure' }]));
    staysText('legend.color', (v) => legend([{ label: 'L', color: v, kind: 'line' }]));
  });
});
