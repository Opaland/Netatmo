// #720: the card « Pourquoi ce jour-là ? » of an unusual day explained by the AI (collector/daynote.py):
// tagged « rédigée par l'IA », « Les chiffres font foi », what was sent shown on the day itself. Pure,
// tested in daynote.test.ts; mounted by views/daynote.ts.
import type { DayNote } from './data';
import { pseudonymLegend, usageLine } from './insight';
import { renderMarkdown } from './markdown';
import { escapeHtml as esc } from './charts';
import { dayLong as longDate } from './glossary';

export const DAY_NOTE_TITLE = 'Pourquoi ce jour-là ?';
export const AI_TAG = "rédigée par l'IA";

/** The card of `note` (a string: the sink wraps it with `html`, a TrustedHTML is not a string). `home`:
 * the short form of Accueil, with the link to the day. */
export function dayNoteHtml(note: DayNote, day: string, home = false): string {
  const verified =
    note.verified === false ? ' <strong>Attention : certains nombres du texte n’ont pas pu être vérifiés.</strong>' : '';
  const foot = `<p class="hint muted day-note-trust">Les chiffres font foi : l’IA ne fait que commenter ceux calculés par l’application.${verified}</p>`;
  const h = home ? 'h2' : 'h3'; // inline, under « Jours inhabituels »
  const head = `<div class="card-head"><${h} id="day-note-title">${esc(DAY_NOTE_TITLE)}</${h}><span class="tag">${esc(AI_TAG)}</span></div>`;
  if (home)
    return `<section class="card insight day-note" id="day-note" aria-labelledby="day-note-title">${head}
      <p class="card-sub">${esc(longDate(day))}</p>
      <div class="md">${renderMarkdown(note.markdown)}</div>
      ${foot}
      <p class="card-foot"><a class="link" href="#historique-jours-${esc(day)}">Voir le jour signalé</a></p></section>`;
  const legend = pseudonymLegend(note.pseudonyms);
  return `<section class="insight day-note day-note-inline" id="day-note" aria-labelledby="day-note-title">${head}
    <div class="md">${renderMarkdown(note.markdown, 4)}</div>
    ${foot}
    <p class="hint muted insight-usage">${esc(usageLine(note.model, note.usage))}</p>
    ${
      note.facts
        ? `<details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      <pre class="facts-json">${esc(JSON.stringify(note.facts, null, 2))}</pre>
      ${
        legend.length
          ? `<p class="hint muted">Les pièces et les prises sont envoyées sous un pseudonyme. Correspondance, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, n]) => `<li>${esc(a)} = ${esc(n)}</li>`).join('')}</ul>`
          : ''
      }</details>`
        : ''
    }</section>`;
}
