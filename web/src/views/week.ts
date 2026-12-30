// #726: the card « Cette semaine » of the Accueil, loaded on demand (lazyCard) so that the first
// screen keeps its budget (CONTRIBUTING.md § 2). Folded to one line (a <summary>): the Accueil holds in
// three iPhone screens (#311, e2e/hauteurs-limites.mjs) with too little room for an open card.
import { daysBetween, sideYears } from '../periods';
import { type DayRecord, pctChange } from '../aggregate';
import { loadWeekNote } from '../data';
import { shownExpected, shownGap } from '../analysis';
import { ds, datasetDoc } from '../app';
import { comparison } from '../components';
import { type NoForecast, NO_FORECAST_TEXT, type ThreadDay, type WeekForecast, readForecast, readMade, threadDays, weekForecast } from '../forecast';
import { fmt1 } from '../glossary';
import { html } from '../trusted';
import { costAvailable, costOf, esc, fmtEur, fmtKwh, lastDay, longDate, nf0, table, tableToggle } from '../ui';
import { NO_CLIMATE_TEXT, WEEK_NOISE, type WeekSummary, spanText, weekSummary } from '../week';
import { weekNoteHtml, weekNoteOf } from '../week-note';
import { unmeasuredPhrase, withoutRooms } from '../room-offline';
import { roomNameShown, stoppedIds } from './offline-rooms';
import { judgedOut } from './quality';
import { heatingPrice } from './setpoint';

/** The figures of the card for the records shown (the selection of the Accueil). */
export function summaryOf(records: DayRecord[]): WeekSummary {
  const last = lastDay();
  const exclude = ds!.weather ? judgedOut(ds!.records, '0000-01-01', last) : new Set<string>();
  return weekSummary(records, ds!.weather ?? null, exclude, last, (from, to) => (costAvailable() ? costOf(records, from, to) : null), undefined, {
    keep: stoppedIds(),
    excludeWithout: (out) => judgedOut(withoutRooms(ds!.records, out).records, '0000-01-01', last),
  });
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
    <p>Entre ${esc(fmtKwh(f.low))} et ${esc(fmtKwh(f.high))}, neuf fois sur dix.${versus}</p>
    <p class="hint muted">Chauffage seul, d’après ce que le logement consomme selon la température dehors (saison ${esc(f.season.replace('-', '–'))}) et la prévision Open-Meteo${
      made ? ` relevée le ${esc(longDate(made))}` : ''
    }. La fourchette compte les écarts passés du logement et une météo annoncée à un degré près environ.</p>
  </div>`;
}

const gap = (v: number) => `${v > 0 ? '+' : '−'}${fmtKwh(Math.abs(v))}`;

/** « Aucun jour inhabituel » holds for the days judged only: the others are said. */
function noneUnusual(w: WeekSummary): string {
  if (!w.heating) return 'Jours inhabituels : seul le chauffage est jugé, la sélection n’en contient pas.';
  if (!w.enough) return 'Jours inhabituels : pas encore assez de jours de chauffage relevés pour juger.';
  const others = 'doux, sans chauffage ou pas relevés en entier';
  if (!w.judged) return `Jours inhabituels : aucun jour à juger cette semaine (${others}).`;
  const days = daysBetween(w.from, w.to);
  if (w.judged >= days) return 'Aucun jour inhabituel.';
  return w.judged > 1
    ? `Aucun jour inhabituel parmi les ${w.judged} jours jugés sur ${days} (les autres : ${others}).`
    : `Un seul jour jugé sur ${days}, il n’est pas inhabituel (les autres : ${others}).`;
}

export function weekHtml(w: WeekSummary, ahead = '', nameOf: (id: string, out?: ReadonlySet<string>) => string = (id) => id, note = ''): string {
  const span = spanText(w.from, w.to);
  const vs = `vs les mêmes jours de ${sideYears(w.beforeFrom, w.beforeTo)}, à climat égal`;
  const climate = w.climate !== null ? comparison(w.climate, vs, { neutral: Math.abs(Math.round(w.climate)) < WEEK_NOISE }) : `<span class="delta neutral">${esc(NO_CLIMATE_TEXT[w.noClimate!])}</span>`;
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
        : `<p class="week-unusual-none">${noneUnusual(w)}</p>`;
  return `<details class="card fold week-fold" id="week-card">
    <summary><h2>Cette semaine</h2> <span class="fold-sub">${esc(span)}</span></summary>
    <p class="week-figures"><b class="num">${esc(fmtKwh(w.kwh))}</b>${w.eur !== null ? ` · ${esc(`≈ ${fmtEur(w.eur)}`)} au prix du contrat, hors abonnement` : ''}</p>
    <p class="week-climate">${climate}</p>
    ${w.climate !== null && w.leftOut.size ? `<p class="hint muted" id="week-left-out">Comparaison ${esc(unmeasuredPhrase(w.leftOut, nameOf))}.</p>` : ''}
    ${unusual}
    <p class="hint muted">Les 7 derniers jours complets des données. « À climat égal » : le chauffage par degré-jour, comparé aux mêmes dates de l’an dernier ; sur une seule semaine, un écart de moins de ${WEEK_NOISE}\u00a0% arrive souvent sans que rien n’ait changé. Un jour inhabituel s’écarte nettement de ce qu’annonçait la température dehors, la règle de l’alerte du lendemain et de l’Historique.</p>
    ${note}
    ${ahead}
  </details>`;
}

const noteDoc = datasetDoc((d) => loadWeekNote(d));

/** #793: the text of the week for the card, '' without one (or not yet: `redraw` when it arrives). */
function noteHtml(redraw: () => void): string {
  if (!ds?.meta.has_week_note) return '';
  const note = weekNoteOf(noteDoc.get(ds, (ok) => ok && redraw()));
  return note ? weekNoteHtml(note, lastDay()) : '';
}

/** Fills the zone of the Accueil. The card keeps its fold when the text arrives. */
export function fillWeek(zone: HTMLElement | null, records: DayRecord[]) {
  if (!zone?.isConnected) return;
  const open = zone.querySelector<HTMLDetailsElement>('#week-card')?.open;
  zone.innerHTML = html(
    weekHtml(summaryOf(records), aheadHtml(forecastOf(records), costAvailable() ? heatingPrice() : null, readMade(ds!.forecastMade)), roomNameShown(), noteHtml(() => fillWeek(zone, records))),
  );
  if (open) zone.querySelector<HTMLDetailsElement>('#week-card')!.open = true;
}

const WEEKDAY = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const weekday = (day: string) => WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()];
const degrees = (t: number | null) => (t === null ? '–' : nf0.format(Math.round(t) + 0)); // + 0: never « -0 »

/**
 * #884: « Le chauffage, jour après jour », the thread of the Accueil. One bar a day on one axis
 * (kWh of heating): plain when measured, hatched when expected, never the colour alone; the outdoor
 * mean is written under each day, not drawn on a second axis. `price`: €/kWh of the heating today.
 */
export function threadHtml(days: ThreadDay[], f: WeekForecast | NoForecast, price: number | null): string {
  const past = days.filter((d) => !d.ahead);
  const next = days.filter((d) => d.ahead);
  const measured = past.filter((d) => d.kwh !== null);
  const sum = measured.reduce((s, d) => s + (d.kwh ?? 0), 0);
  const max = Math.max(1, ...days.map((d) => d.kwh ?? 0));
  const pastSpan = past.length ? spanText(past[0].day, past[past.length - 1].day) : '';
  const partial = measured.length < past.length ? `, ${measured.length} jour${measured.length > 1 ? 's' : ''} sur ${past.length}` : '';
  const ahead = typeof f === 'string' ? null : f;
  const said = (d: ThreadDay) => `${longDate(d.day)} : ${d.kwh === null ? 'chauffage non relevé' : `${d.ahead ? '≈\u00a0' : ''}${fmtKwh(d.kwh)}`}${d.mean === null ? '' : `, ${fmt1(d.mean)} °C dehors${d.ahead ? ' annoncés' : ''}`}`;
  const bar = (d: ThreadDay) =>
    `<span class="${d.ahead ? 'next' : ''}${d.kwh === null ? ' none' : ''}" style="height:${Math.round(((d.kwh ?? 0) / max) * 100)}%" title="${esc(said(d))}"></span>`;
  const rows = days.map((d) => [esc(longDate(d.day)), d.kwh === null ? '—' : esc(fmtKwh(d.kwh)), d.mean === null ? '—' : esc(`${fmt1(d.mean)} °C`), d.ahead ? 'attendu' : 'mesuré']);
  const label = `Chauffage par jour : ${fmtKwh(sum)} mesurés ${pastSpan}${ahead ? `, ≈\u00a0${fmtKwh(ahead.kwh)} attendus ${spanText(ahead.from, ahead.to)}` : ''}`; // spanText ends on « nov. »: no second full stop (#746)
  return `<div class="card-head"><h2 id="thread-title">Le chauffage, jour après jour</h2></div>
    <div class="thread-heads">
      <p><b class="num">${esc(fmtKwh(sum))}</b> <span class="muted">mesurés ${esc(pastSpan)}${esc(partial)}</span></p>
      ${
        ahead
          ? `<p><b class="num">≈\u00a0${esc(fmtKwh(ahead.kwh))}</b> <span class="muted">attendus ${esc(spanText(ahead.from, ahead.to))}${price !== null ? `, ${esc(`≈\u00a0${fmtEur(ahead.kwh * price)}`)}` : ''}</span></p>`
          : ''
      }
    </div>
    <div class="thread${next.length ? ' has-next' : ''}" style="--thread-days:${days.length};--thread-past:${past.length}">
      <div class="thread-bars" role="img" aria-label="${esc(label)}">${days.map(bar).join('')}</div>
      <div class="thread-axis" aria-hidden="true">${days.map((d) => `<span>${weekday(d.day)}</span>`).join('')}</div>
      <div class="thread-axis muted" aria-hidden="true">${days.map((d) => `<span>${esc(degrees(d.mean))}</span>`).join('')}</div>
    </div>
    <p class="thread-key muted" aria-hidden="true"><span>mesuré</span><span>°C dehors</span>${next.length ? '<span>attendu</span>' : '<span></span>'}</p>
    ${typeof f === 'string' && NO_FORECAST_TEXT[f] ? `<p class="hint muted">${esc(NO_FORECAST_TEXT[f])}</p>` : ''}
    ${tableToggle(table(['Jour', 'Chauffage', 'Dehors', 'Relevé'], rows))}
    <p class="card-foot"><a class="link" href="#historique">Les mois et les années : Historique</a></p>`;
}

/** Fills the thread card of the Accueil. */
export function fillThread(card: HTMLElement | null, records: DayRecord[]) {
  if (!card?.isConnected) return;
  const f = forecastOf(records);
  card.removeAttribute('aria-busy');
  card.innerHTML = html(threadHtml(threadDays(records, ds!.weather ?? null, lastDay(), typeof f === 'string' ? [] : f.days), f, costAvailable() ? heatingPrice() : null));
}
