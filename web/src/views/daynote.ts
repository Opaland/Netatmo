// #720: « Pourquoi ce jour-là ? » — an unusual day explained in two or three sentences by the AI
// (collector/daynote.py, through the harness collector/claude.py). The numbers come from the app's own
// computations; the AI only comments them: the card says so (« Les chiffres font foi »), is tagged
// « rédigée par l'IA », and shows what was sent (pseudonyms only). Nothing is shown without a text.
// Loaded on demand: on the day an alert links to (« Le jour signalé », #725) and on Accueil the day
// after (the last day of data).
import { anomalies } from '../analysis';
import { ds, datasetDoc } from '../app';
import { dayNoteOf, loadDayNotes } from '../data';
import { dayNoteHtml } from '../daynote';
import { html } from '../trusted';
import { judgedOut } from './quality';

const notesDoc = datasetDoc((d) => loadDayNotes(d));

/**
 * The card of `day` once the texts are loaded, '' when there is none (or not yet: `redraw` is called
 * when they arrive). Without the meta's flag nothing is loaded at all.
 */
export function dayNoteFor(day: string, redraw: () => void, home = false): string {
  if (!ds?.meta.has_day_notes) return '';
  const note = dayNoteOf(notesDoc.get(ds, (ok) => ok && redraw()), day);
  return note ? dayNoteHtml(note, day, home) : '';
}

/**
 * M2 (code review of 03/12): the text of `day` is written once, the night after; a heating room filled
 * in late (collector/sync.py) can take the day back from the unusual ones. Accueil shows the text only
 * while the rule of « Jours inhabituels » (the same as the collector's) still finds the day unusual.
 */
export function stillUnusual(day: string): boolean {
  if (!ds?.weather) return false;
  return anomalies(ds.records, ds.weather, judgedOut(ds.records, '0000-01-01', day)).some((a) => a.day === day);
}

/** Accueil: the text of the last day of data, in `zone`, if the AI wrote one and the day is still unusual. */
export function mountHomeNote(zone: HTMLElement | null, last: string) {
  if (!zone) return;
  const fill = () => {
    if (zone.isConnected) zone.innerHTML = html(stillUnusual(last) ? dayNoteFor(last, fill, true) : '');
  };
  fill();
}
