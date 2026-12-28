// #793: « Le mot de la semaine », three lines written by the collector's agent (collector/weekly.py)
// about the last seven days of data. Pure, tested in week-note.test.ts; mounted by views/week.ts.
// The numbers come from the app's own computations, the AI only comments them: the card says so.
import { escapeHtml as esc } from './charts';
import { renderMarkdown } from './markdown';
import { spanText } from './week';

export interface WeekNote {
  period: string;
  from: string; // YYYY-MM-DD
  to: string;
  markdown: string;
  verified?: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The note, or null: none written, or not the shape the collector writes. */
export function weekNoteOf(doc: unknown): WeekNote | null {
  if (!doc || typeof doc !== 'object') return null;
  const note = doc as Partial<WeekNote>;
  const ok = typeof note.markdown === 'string' && !!note.markdown.trim() && typeof note.from === 'string' && DAY.test(note.from) && typeof note.to === 'string' && DAY.test(note.to);
  return ok ? (note as WeekNote) : null;
}

/** The days a note stays shown after its week: the next one comes within seven. */
const FRESH_DAYS = 6;

/** The block of the card, '' for a note of another week than the data (`last`: the last day of data). */
export function weekNoteHtml(note: WeekNote, last: string): string {
  const age = (Date.parse(last) - Date.parse(note.to)) / 86_400_000;
  if (!(age >= 0 && age <= FRESH_DAYS)) return '';
  const unverified = note.verified === false ? ' <strong>Attention : certains nombres du texte n’ont pas pu être vérifiés.</strong>' : '';
  return `<div class="week-note" id="week-note">
    <h3>Le mot de la semaine <span class="tag">${esc("rédigé par l'IA")}</span></h3>
    <p class="hint muted">${esc(spanText(note.from, note.to))}</p>
    <div class="md">${renderMarkdown(note.markdown, 4)}</div>
    <p class="hint muted">Les chiffres font foi : l’IA ne fait que commenter ceux calculés par l’application.${unverified}</p>
  </div>`;
}
