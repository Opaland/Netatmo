// #726: the card « Cette semaine » of the Accueil, loaded on demand (lazyCard) so that the first
// screen keeps its budget (CONTRIBUTING.md § 2). Folded to one line (a <summary>): the Accueil holds in
// three iPhone screens (#311, e2e/hauteurs-limites.mjs) with too little room for an open card.
import type { DayRecord } from '../aggregate';
import { shownExpected, shownGap } from '../analysis';
import { ds } from '../app';
import { comparison } from '../components';
import { html } from '../trusted';
import { costAvailable, costOf, esc, fmtEur, fmtKwh, lastDay, longDate } from '../ui';
import { NO_CLIMATE_TEXT, type WeekSummary, spanText, weekSummary } from '../week';
import { judgedOut } from './quality';

/** The figures of the card for the records shown (the selection of the Accueil). */
export function summaryOf(records: DayRecord[]): WeekSummary {
  const last = lastDay();
  const exclude = ds!.weather ? judgedOut(ds!.records, '0000-01-01', last) : new Set<string>();
  return weekSummary(records, ds!.weather ?? null, exclude, last, (from, to) => (costAvailable() ? costOf(records, from, to) : null));
}

const gap = (v: number) => `${v > 0 ? '+' : '−'}${fmtKwh(Math.abs(v))}`;

export function weekHtml(w: WeekSummary): string {
  const span = spanText(w.from, w.to);
  const vs = `vs les mêmes jours de ${w.beforeTo.slice(0, 4)}, à climat égal`;
  const climate = w.climate !== null ? comparison(w.climate, vs) : `<span class="delta neutral">${esc(NO_CLIMATE_TEXT[w.noClimate!])}</span>`;
  const unusual =
    w.noClimate === 'sans-meteo'
      ? '<p class="hint muted">Jours inhabituels : température extérieure non relevée, ils ne peuvent pas être jugés.</p>'
      : w.unusual.length
        ? `<p class="week-unusual-title">${w.unusual.length > 1 ? `${w.unusual.length} jours inhabituels` : '1 jour inhabituel'} :</p><ul class="week-unusual">${w.unusual
            .map(
              (a) =>
                `<li><a class="link" href="#historique-jours-${a.day}">${esc(longDate(a.day))}</a> : ${esc(fmtKwh(a.kwh))} de chauffage pour ${esc(
                  fmtKwh(shownExpected(a)),
                )} attendus (${esc(gap(shownGap(a)))})</li>`,
            )
            .join('')}</ul>`
        : '<p class="week-unusual-none">Aucun jour inhabituel.</p>';
  return `<details class="card fold week-fold" id="week-card">
    <summary><h2>Cette semaine</h2> <span class="fold-sub">${esc(span)}</span></summary>
    <p class="week-figures"><b class="num">${esc(fmtKwh(w.kwh))}</b>${w.eur !== null ? ` · ${esc(`≈ ${fmtEur(w.eur)}`)} au prix du contrat, hors abonnement` : ''}</p>
    <p class="week-climate">${climate}</p>
    ${unusual}
    <p class="hint muted">Les 7 derniers jours complets des données. « À climat égal » : le chauffage par degré-jour, comparé aux mêmes dates de l’an dernier. Un jour inhabituel s’écarte nettement de ce qu’annonçait la température dehors, la règle de l’alerte du lendemain et de l’Historique.</p>
  </details>`;
}

/** Fills the zone of the Accueil. */
export function fillWeek(zone: HTMLElement | null, records: DayRecord[]) {
  if (!zone?.isConnected) return;
  zone.innerHTML = html(weekHtml(summaryOf(records)));
}
