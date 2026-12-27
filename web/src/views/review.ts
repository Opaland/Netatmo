// #722: the reviews of the heating season and of the year written by the AI, in the Rapport annuel of
// `year`: the season that ends in it, then the year itself. Loaded on demand (lazyCard, report.ts), and
// bilan.enc.json only with the meta's flag `has_bilan`; a failed read says so (A2), the report stays.
import { datasetDoc, ds } from '../app';
import { type Dataset, loadReviews, reviewNoteOf } from '../data';
import { reviewBounds, reviewNoteHtml, reviewPeriodsFor } from '../review-note';
import { html } from '../trusted';
import { esc } from '../ui';
import { comparedYears } from './offline-rooms';

const reviewsDoc = datasetDoc((d: Dataset) => loadReviews(d));

/** #1031: days without a reading leave the comparison of this period, as the report counts it. */
function hasLostDays(period: string): boolean {
  const [from, to] = reviewBounds(period) ?? ['', ''];
  const first = ds!.records.reduce((a, r) => (!a || r.day < a ? r.day : a), '');
  const start = from > first ? from : first;
  return !!from && !!first && [...comparedYears(ds!.records, start, to).cut].some((d) => d >= start);
}

export function renderReviews(zone: HTMLElement | null, year: number) {
  if (!zone || !ds?.meta.has_bilan) return;
  const fill = () => {
    if (!zone.isConnected) return;
    const doc = reviewsDoc.get(ds, () => fill());
    if (reviewsDoc.status(ds) === 'failed') {
      zone.innerHTML = html(`<p class="hint muted" id="review-failed">${esc(navigator.onLine ? 'Bilan rédigé par l’IA : le texte n’a pas pu être lu.' : 'Bilan rédigé par l’IA : disponible au prochain accès réseau.')}</p>`);
      return;
    }
    const notes = reviewPeriodsFor(year).flatMap((p) => reviewNoteOf(doc, p) ?? []);
    zone.innerHTML = html(notes.map((n) => reviewNoteHtml(n, hasLostDays(n.period))).join(''));
  };
  fill();
}
