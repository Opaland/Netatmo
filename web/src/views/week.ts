// #726: the card « Cette semaine » of the Accueil, loaded on demand (lazyCard) so that the first
// screen keeps its budget (CONTRIBUTING.md § 2). Folded to one line (a <summary>): the Accueil holds in
// three iPhone screens (#311, e2e/hauteurs-limites.mjs) with too little room for an open card.
import { type DayRecord, pctChange } from '../aggregate';
import { shownExpected, shownGap } from '../analysis';
import { ds } from '../app';
import { comparison } from '../components';
import { type NoForecast, NO_FORECAST_TEXT, type WeekForecast, readForecast, readMade, weekForecast } from '../forecast';
import { fmt1 } from '../glossary';
import { html } from '../trusted';
import { costAvailable, costOf, esc, fmtEur, fmtKwh, lastDay, longDate, nf0 } from '../ui';
import { NO_CLIMATE_TEXT, type WeekSummary, spanText, weekSummary } from '../week';
import { judgedOut } from './quality';
import { heatingPrice } from './setpoint';

/** The figures of the card for the records shown (the selection of the Accueil). */
export function summaryOf(records: DayRecord[]): WeekSummary {
  const last = lastDay();
  const exclude = ds!.weather ? judgedOut(ds!.records, '0000-01-01', last) : new Set<string>();
  return weekSummary(records, ds!.weather ?? null, exclude, last, (from, to) => (costAvailable() ? costOf(records, from, to) : null));
}

/** #799: the heating of the days to come for the records shown, or why there is none. */
export function forecastOf(records: DayRecord[]): WeekForecast | NoForecast {
  const last = lastDay();
  const exclude = ds!.weather ? judgedOut(ds!.records, '0000-01-01', last) : new Set<string>();
  return weekForecast(records, ds!.weather ?? null, readForecast(ds!.forecast), exclude, last);
}

/**
 * #799: « Les jours qui viennent », under the week gone by. `price`: €/kWh of the heating today
 * (null: kWh only); `made`: the day the forecast was read.
 */
export function aheadHtml(f: WeekForecast | NoForecast, price: number | null, made: string | null): string {
  if (typeof f === 'string') return NO_FORECAST_TEXT[f] ? `<p class="hint muted" id="week-ahead">${esc(NO_FORECAST_TEXT[f])}</p>` : '';
  const n = f.days.length;
  const eur = price !== null ? ` · ${esc(`≈\u00a0${fmtEur(f.kwh * price)}`)} au prix actuel` : '';
  // « +38 % » needs a week gone by with some heating; a mild one says the temperatures only
  const pct = f.past && f.past.kwh > 0 ? pctChange(f.kwh, f.past.kwh) : null;
  const versus = f.past
    ? ` ${esc(fmt1(f.mean))} °C annoncés en moyenne dehors, contre ${esc(fmt1(f.past.mean))} °C ces ${n} derniers jours${
        pct !== null && Math.abs(pct) >= 1 ? ` : <b>${pct > 0 ? '+' : '−'}${esc(nf0.format(Math.abs(pct)))}\u00a0%</b> de chauffage attendu` : ''
      }.`
    : ` ${esc(fmt1(f.mean))} °C annoncés en moyenne dehors.`;
  return `<div class="week-ahead" id="week-ahead">
    <h3>Les jours qui viennent <span class="fold-sub">${esc(spanText(f.from, f.to))}</span></h3>
    <p class="week-figures"><b class="num">≈\u00a0${esc(fmtKwh(f.kwh))}</b> de chauffage attendus${eur}</p>
    <p>Entre ${esc(fmtKwh(f.low))} et ${esc(fmtKwh(f.high))} (fourchette à 95\u00a0%).${versus}</p>
    <p class="hint muted">Chauffage seul, d’après ce que le logement consomme selon la température dehors (saison ${esc(f.season.replace('-', '–'))}) et la prévision Open-Meteo${
      made ? ` relevée le ${esc(longDate(made))}` : ''
    }. La fourchette vient des écarts passés du logement à température connue : l’erreur de la météo annoncée s’y ajoute.</p>
  </div>`;
}

const gap = (v: number) => `${v > 0 ? '+' : '−'}${fmtKwh(Math.abs(v))}`;

export function weekHtml(w: WeekSummary, ahead = ''): string {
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
    ${ahead}
  </details>`;
}

/** Fills the zone of the Accueil. */
export function fillWeek(zone: HTMLElement | null, records: DayRecord[]) {
  if (!zone?.isConnected) return;
  zone.innerHTML = html(weekHtml(summaryOf(records), aheadHtml(forecastOf(records), costAvailable() ? heatingPrice() : null, readMade(ds!.forecastMade))));
}
