// Printable annual report ("Rapport annuel").
import { type Category, type DayRecord, MONTHS_SHORT, minusYears, monthlyByYear, onWeather, pctChange, perDjuChange, rawRecords } from '../aggregate';
import { djuBetween, fitSeason, roomDeltas, signaturePoints } from '../analysis';
import { TOO_FEW_COLD, coldTotal, comparedCold, djuMethodText } from '../dju';
import { ds, rerender, setState, state } from '../app';
import { type ClimateFigures, climateSentence } from '../climate-line';
import { barChart } from '../charts';
import { uncertainDays } from '../checks';
import { cutDays } from './quality';
import { PARTLY, comparedYears, offlineInfo } from './offline-rooms';
import { verdictWood, woodOver } from './wood-state';
import { withWood as addWood } from '../isolation';
import { offlineText, runStart, unmeasuredIn } from '../room-offline';
import { WITH_SUBSCRIPTION } from '../synthese';
import { bucketMarks, coveredYear, monthKeys, monthsCovered, shortDate, windowSuffix, yoyCaveat, yoyWindow } from '../periods';
import { CO2_DEFAULT, CO2_SOURCE, co2Factor, fmtCo2, fmtFactor } from '../money';
import {
  activeRooms,
  avgPrice,
  costOf,
  delta,
  drawWaterfall,
  chartValues,
  esc,
  firstDay,
  fmtEur,
  fmtKwh,
  lastDay,
  longDate,
  nf0,
  UNMEASURED_CELL,
  pct,
  table,
  yearColor,
} from '../ui';
import { localDay } from '../glossary';
import { tenant } from '../tenant';
import { html } from '../trusted';
import { lazyAction, lazyCard } from '../lazy';

/**
 * #1006: radiators switched off on purpose on either side of the comparison (a stove…): their part
 * of the fall is that, not the household's effort. Nothing to say of a rise: a radiator switched off
 * makes none.
 */
function stoppedInFall(from: string, to: string, change: number, records: DayRecord[]): ClimateFigures['stopped'] {
  if (change >= 0) return null;
  // each raw room, a bedroom of a group on its own: one heated again since is no part of a fall
  const deltas = roomDeltas(rawRecords(records), from, to);
  const names = new Map(activeRooms().map((r) => [r.id, r.name]));
  const shown = (room: string) => names.get(ds!.roomMap?.get(room) ?? room);
  const touches = (x: { from: string; to: string }, f: string, t: string) => x.to >= f && x.from <= t;
  const runs = offlineInfo().raw.runs.filter((x) => {
    const d = deltas.get(x.room);
    // off all along: no change
    return x.stopped && shown(x.room) && d && d.now < d.before && runStart(x) > minusYears(from) && (touches(x, from, to) || touches(x, minusYears(from), minusYears(to)));
  });
  const off = [...new Map(runs.map((run) => [run.room, { name: shown(run.room)!, run }])).values()];
  if (!off.length) return null;
  return { wood: off.every((s) => s.run.stopped?.reason === 'poele'), rooms: esc([...new Set(off.map((s) => `${s.name}, radiateur ${offlineText(s.run)}`))].join(' ; ')) };
}

/**
 * The comparison of a year with the one before (#297, the same window in both years) and its figures
 * « à climat égal », read by the full report and the anonymised one (#1139).
 */
export function yearComparison(year: number) {
  const all = ds!.records;
  const last = lastDay();
  const first = firstDay();
  const uncertain = uncertainDays(all, ds!.estimated, first, last);
  const win = yoyWindow(year, first, last);
  const cmpFrom = win?.from ?? `${year}-01-01`;
  const cmpTo = win?.to ?? (`${year}-12-31` < last ? `${year}-12-31` : last);
  // #570: a room without any reading on one side (the water heater all of 2024, a radiator added
  // since) is left out of every change and named; its own line says « non mesuré », never 0
  const both = win ? comparedYears(all, cmpFrom, cmpTo) : null;
  // the estimated or missing days of what is compared (the rooms left out are said apart)
  // #1027: the days without a reading are out of the comparison, no longer a doubt about it
  const doubt = both?.names.length ? uncertainDays(both.records, ds!.estimated, first, last) : uncertain;
  const doubts = yoyCaveat(win, both?.cut.size ? new Set([...doubt].filter((d) => !both.cut.has(d))) : doubt, { toDate: false, cuts: cutDays() });
  const caveat = [doubts, both?.days ?? ''].filter(Boolean).join(' · ');
  const comparable = both?.records ?? all;
  const cmp = comparable.filter((r) => r.day >= cmpFrom && r.day <= cmpTo);
  const prev = win ? comparable.filter((r) => r.day >= win.prevFrom && r.day <= win.prevTo) : [];
  const weather = both ? both.weather : ds!.weather;
  const w = weather ? djuBetween(weather, cmpFrom, cmpTo) : null;
  const wPrev = weather && win ? djuBetween(weather, win.prevFrom, win.prevTo) : null;
  const heat = (rs: DayRecord[]) => onWeather(rs, weather!).reduce((s, r) => s + (r.cat === 'heating' ? r.kwh : 0), 0);
  // #638: « à climat égal » by the one rule of Année par année (null: too mild a span, or no heating
  // the year before: the line is left out, never « +∞ % »)
  const change = w && wPrev ? perDjuChange(heat(cmp), w.dju, heat(prev), wPrev.dju) : null;
  // #1006: with the stove's wood, on the same days and by the same rule: its heat is no effort of the home
  const burnt: [number, number] = win && w && wPrev && change !== null ? [woodOver(cmpFrom, cmpTo, both?.cut)?.kwh ?? 0, woodOver(win.prevFrom, win.prevTo, both?.cut)?.kwh ?? 0] : [0, 0];
  const withWood = Math.max(...burnt) >= 1 ? perDjuChange(heat(cmp) + burnt[0], w!.dju, heat(prev) + burnt[1], wPrev!.dju) : null;
  const climate: ClimateFigures | null =
    change === null ? null : { change, withWood, burnt, caveat: esc(caveat), stopped: withWood === null ? stoppedInFall(cmpFrom, cmpTo, change, comparable) : null };
  return { win, cmpFrom, cmpTo, both, doubts, caveat, comparable, cmp, prev, climate, w, wPrev };
}

/**
 * The « Par pièce » lines of a yearly report, the full one and the anonymised one: the two columns are the
 * days compared, or « 2 080 contre 1 777, −5 % »; a room left out of the comparison keeps all it read, null
 * where it has no reading. `change`: what its evolution is taken on, null when it is not compared.
 * `mark`: « (en partie) » after a group compared without some of its rooms; its columns are then those of its evolution.
 */
export function roomLines({ win, both, cmpFrom, cmpTo, comparable }: ReturnType<typeof yearComparison>) {
  const all = ds!.records;
  const deltas = roomDeltas(all, cmpFrom, cmpTo);
  const changes = both ? roomDeltas(comparable, cmpFrom, cmpTo) : deltas; // #1027: on the days read
  const line = (id: string) => {
    const off = both?.ids.has(id) ?? false;
    const change = off ? null : (changes.get(id) ?? null);
    const partly = !!change && !!both?.partial.has(id);
    const kwh = (both?.days || partly) && change ? change : deltas.get(id)!;
    const mine = all.filter((x) => x.room === id);
    const cell = (f: string, t: string, v: number) => (off && unmeasuredIn(mine, f, t) ? null : v);
    return { now: cell(cmpFrom, cmpTo, kwh.now), before: win ? cell(win.prevFrom, win.prevTo, kwh.before) : null, change, mark: partly ? PARTLY : '' };
  };
  return { deltas, changes, line };
}

/** What « (en partie) » leaves aside, when a line carries it ('' otherwise): no room is named. */
export const partlyNote = (lines: { mark: string }[]): string =>
  lines.some((l) => l.mark) ? '« en partie » : les kWh et l’évolution de cette ligne laissent de côté ses pièces sans assez de relevés les deux années. Le total de l’année, en tête, les compte.' : '';

/** Which days that table counts, when some have no reading ('' otherwise). `span`: « du 1er juin au 8 nov. », when it is not said elsewhere. */
export function daysReadNote(both: ReturnType<typeof yearComparison>['both'], span = ''): string {
  if (!both?.days) return '';
  return both.records.length
    ? `Tableau et évolution${span && ` ${span}`} : ${both.days}. Le total de l’année, en tête, compte tous les jours${both.ids.size ? ', comme les lignes sans évolution' : ''}.`
    : `Évolution : ${both.days}. Les kWh du tableau${span && `, ${span},`} sont tous ceux mesurés.`;
}

/**
 * #1140: the anonymised report asked for (its year or « lease »), null: the full report. Kept while
 * the page is shown, so that a redraw (theme, chart setting) never puts the names back before printing.
 */
let anonymised: number | 'lease' | null = null;
/** Back to the full report: the page left, or the app locked. */
export const closeAnonymised = () => void (anonymised = null);

function drawAnonymised(view: HTMLElement) {
  return lazyCard(
    () => import('./annual-share'),
    (m) => {
      if (anonymised !== null && view.isConnected) m.renderAnonymised(view, anonymised, (v) => (anonymised = v));
    },
    { zone: view, what: 'Rapport anonymisé' },
  );
}

/**
 * The months of a report, the full one as the anonymised one (#1142): partial months and months with
 * estimated or lost days hatched with a note (#297), and the values drawn in a table below (#743).
 * `keys`: the months (yyyy-mm) behind the labels; `from`, `to`: what the data shown covers.
 */
export function monthsChart(
  chart: HTMLElement,
  labels: string[],
  series: { name: string; color: string; keys: string[]; raw: (number | null)[] }[],
  { from, to }: { from: string; to: string },
  price: number | null,
) {
  const uncertain = uncertainDays(ds!.records, ds!.estimated, firstDay(), lastDay());
  barChart(chart, {
    labels,
    series: series.map(({ name, color, keys, raw }) => {
      const marks = bucketMarks(keys, 'month', from, to, uncertain);
      return { name, color, data: raw.map((v) => (v === null ? null : Math.round(v))), raw, notes: marks.map((k) => k.note), marks: marks.map((k) => k.partial || k.uncertain > 0) };
    }),
    stacked: false,
    price,
  });
  chartValues(
    chart,
    ['Mois', ...series.map((s) => `${s.name} (kWh)`)],
    labels.map((label, i) => [esc(label), ...series.map((s) => s.raw[i] ?? '—')]),
  );
}

export function renderReport(view: HTMLElement) {
  if (anonymised !== null) return void drawAnonymised(view);
  const years = ds!.meta.years;
  const year = state.reportYear ?? years[years.length - 1];
  const all = ds!.records;
  const last = lastDay();
  // #246, #297: what the data really covers (first year started late, year still running)
  const first = firstDay();
  const { from, covFrom, to: end } = coveredYear(year, first, last);
  const months = monthsCovered(covFrom, end);
  const fullYear = covFrom === from && end === `${year}-12-31`;
  const compared = yearComparison(year);
  const { win, cmpFrom, cmpTo, both, doubts, caveat, cmp, prev, climate, w, wPrev } = compared;
  const unmeasured = both?.phrase ?? '';
  const unmeasuredHtml = unmeasured ? `<br><small class="muted">${esc(unmeasured)}</small>` : '';
  const yr = all.filter((r) => r.day >= from && r.day <= end);
  const waterNone = unmeasuredIn(all.filter((r) => r.cat === 'water_heater'), from, end);
  const sum = (rs: DayRecord[], cat?: Category) => rs.reduce((s, r) => s + (!cat || r.cat === cat ? r.kwh : 0), 0);
  const tot = sum(yr);
  // the subscription is counted on the covered days only (not before the collection started)
  const cost = costOf(all, covFrom, end, true);
  // the cold written is the one of the whole period, whatever the days compared; its change, on the days known both years
  const coldYear = ds!.weather && win ? coldTotal(ds!.weather, covFrom, end) : null;
  const cold = coldYear ? comparedCold(ds!.weather!, cmpFrom, cmpTo, win!.cut) : null;
  const { deltas, changes, line } = roomLines(compared);
  const ranked = roomDeltas(all, from, end);
  const roomsSorted = activeRooms()
    .filter((r) => deltas.has(r.id))
    .sort((a, b) => (ranked.get(b.id)?.now ?? 0) - (ranked.get(a.id)?.now ?? 0));
  const roomRows = roomsSorted.map((r) => ({ name: r.name, ...line(r.id) }));
  const partly = partlyNote(roomRows);
  const caveatHtml = caveat ? `<br><small class="muted">${esc(caveat)}</small>` : '';
  const nf1 = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const peak = yr.reduce(
    (best, r) => {
      const v = (best.map.get(r.day) ?? 0) + r.kwh;
      best.map.set(r.day, v);
      if (v > best.v) (best.v = v), (best.d = r.day);
      return best;
    },
    { map: new Map<string, number>(), v: 0, d: '' },
  );
  const slopeOf = (records: DayRecord[]) => {
    const days = ds!.weather ? signaturePoints(records, ds!.weather).get(`${year - 1}-${year}`) : null;
    const f = days ? fitSeason(days) : null;
    return f ? (-f.slope).toFixed(2).replace('.', ',') : null;
  };
  const slope = slopeOf(all);
  // #1021: « Chauffage selon le froid dehors » counts the stove's wood by default: both slopes, named
  const wood = slope === null ? null : verdictWood('all', null);
  const slopeWood = wood ? slopeOf(addWood(all, wood)) : null;
  const slopeAlone = slopeWood !== null && slopeWood !== slope;
  view.innerHTML = html`
  <section class="card report">
    <div class="card-head no-print">
      <h2>Année et impression</h2>
      <div class="controls">
        <label class="select"><span class="sr-only">Année</span><select data-set="reportYear">${years
          .slice()
          .reverse()
          .map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>`)
          .join('')}</select></label>
        <button type="button" class="primary small" id="print">Imprimer / PDF</button>
        <button type="button" class="btn secondary" id="report-anon" data-year-anon="${year}">Rapport anonymisé</button>
        
      </div>
    </div>
    <h2 class="report-title">${esc(ds!.meta.home.name)} — bilan énergie ${year}${end < `${year}-12-31` ? ` <small>(au ${longDate(end)})</small>` : ''}</h2>
    <div class="kpis">
      <article class="kpi"><p class="t-tile">Consommation, chauffage et eau chaude</p><p class="kpi-value">${fmtKwh(tot)}</p><p class="kpi-sub">${win ? delta(sum(cmp), sum(prev), `vs ${year - 1}${fullYear ? '' : ' à date'}`) : delta(tot, 0)}${unmeasuredHtml}${caveatHtml}</p></article>
      ${
        cost !== null && months > 0
          ? `<article class="kpi"><p class="t-tile">Coût estimé, chauffage et eau chaude (${WITH_SUBSCRIPTION})</p><p class="kpi-value">${fmtEur(cost)}</p><p class="kpi-sub">${months < 1 ? `du ${shortDate(covFrom)} au ${shortDate(end)}` : `${fmtEur(cost / months)} par mois en moyenne`}${
              fullYear || months < 1 ? '' : ` <small class="muted">sur ${nf1(months)} mois (du ${shortDate(covFrom)} au ${shortDate(end)})</small>`
            }</p></article>`
          : ''
      }
      ${waterNone ? `<article class="kpi"><p class="t-tile">Chauffage / chauffe-eau</p><p class="kpi-value">${fmtKwh(sum(yr, 'heating'))}</p><p class="kpi-sub">chauffage seul : chauffe-eau non mesuré en ${year}</p></article>` : `<article class="kpi"><p class="t-tile">Chauffage / chauffe-eau</p><p class="kpi-value">${nf0.format((sum(yr, 'heating') / Math.max(tot, 1)) * 100)} % / ${nf0.format((sum(yr, 'water_heater') / Math.max(tot, 1)) * 100)} %</p><p class="kpi-sub">${fmtKwh(sum(yr, 'heating'))} · ${fmtKwh(sum(yr, 'water_heater'))}</p></article>`}
      ${coldYear ? `<article class="kpi"><p class="t-tile">Froid de l'année (degrés-jours)</p><p class="kpi-value">${coldYear}</p><p class="kpi-sub">${cold ? `${delta(cold.now, cold.before, `de froid vs ${year - 1}`)}${cold.note ? `<br><small class="muted">${esc(cold.note)}</small>` : ''}` : TOO_FEW_COLD}</p></article>` : ''}
    </div>
    <h3>Faits marquants</h3>
    <ul class="facts">
      <li>Empreinte carbone : <strong>≈ ${fmtCo2(tot * co2Factor(ds!.source))}</strong> (${fmtKwh(tot)} × ${fmtFactor(co2Factor(ds!.source))}, ${co2Factor(ds!.source) === CO2_DEFAULT ? esc(CO2_SOURCE) : 'facteur choisi par le foyer'}).</li>
      ${peak.d ? `<li>Jour le plus consommateur : <strong>${longDate(peak.d)}</strong> (${fmtKwh(peak.v)}).</li>` : ''}
      ${roomsSorted[0] ? `<li>Pièce la plus consommatrice : <strong>${esc(roomsSorted[0].name)}</strong> (${fmtKwh(ranked.get(roomsSorted[0].id)?.now ?? 0)}).</li>` : ''}
      ${climate ? `<li>${climateSentence(climate, year, true)}</li>` : ''}
      ${slope !== null ? `<li>Signature de la saison ${year - 1}–${year} : <strong>${slope} kWh</strong>${slopeAlone ? ' d’électricité' : ''} de plus par jour pour chaque degré en moins dehors${slopeAlone ? `, ${slopeWood} kWh avec le bois du poêle` : ''}.</li>` : ''}
      ${[...ds!.estimated].some((k) => k.slice(-10).startsWith(String(year))) ? `<li class="muted">Certains jours de ${year} ont été reconstitués à partir des totaux mensuels du serveur (jours estimés).</li>` : ''}
    </ul>
    ${ds!.meta.has_bilan ? '<div id="report-review-zone"></div>' : ''}
    <h3>Mois par mois</h3>
    <div class="chart" id="report-chart" role="img" aria-label="Consommation mensuelle comparée à l'année précédente"></div>
    <h3>Par pièce</h3>
    ${win ? '<div class="chart" id="report-waterfall" role="img" aria-label="Évolution par pièce"></div>' : ''}
    ${win?.label ? `<p class="hint muted">Comparaison sur la même période des deux années : ${esc(win.label)}.${doubts.includes('jour') ? ` ${esc(doubts)}.` : ''}</p>` : doubts ? `<p class="hint muted">${esc(doubts)} : l'évolution en est faussée.</p>` : ''}
    ${both?.days ? `<p class="hint muted" id="report-days-read">${esc(daysReadNote(both))}</p>` : ''}
    ${unmeasured ? `<p class="hint muted">Évolution ${esc(unmeasured)} : « non mesuré » n’est pas 0.</p>` : ''}
    ${partly ? `<p class="hint muted">${esc(partly)}</p>` : ''}
    ${table(
      ['Pièce', `${year} kWh`, `${year - 1} kWh`, 'Évolution'],
      roomRows.map(({ name, now, before, change, mark }) => {
        const pc = change ? pctChange(change.now, change.before) : null;
        return [esc(name + mark), now ?? UNMEASURED_CELL, win ? (before ?? UNMEASURED_CELL) : '—', pc === null ? '—' : pct(pc)];
      }),
    )}
    <div id="report-extras"></div>
    <div id="report-dpe-zone"></div>
    <p class="hint muted">Rapport généré le ${longDate(localDay())} par l'application Historique énergie. Données Intuis${ds!.weather ? ', météo ' + (ds!.meta.weather_source === 'netatmo' ? 'station Netatmo' : 'Open-Meteo') : ''}${ds!.linky.size && !tenant().on ? ', compteur Linky' : ''}.${w && wPrev ? ` Degrés-jours : ${esc(djuMethodText(ds!.meta.weather_source))}.` : ''}</p>
  </section>`;
  const m = monthlyByYear(all);
  const shown = [year - 1, year].filter((y) => m.has(y));
  monthsChart(
    document.getElementById('report-chart')!,
    MONTHS_SHORT,
    shown.map((y) => ({ name: String(y), color: yearColor(y), keys: monthKeys(y), raw: m.get(y)! })),
    { from: first, to: last },
    avgPrice(),
  );
  // #570: the rooms not measured on both sides are no step of the waterfall (named above it)
  // #1016: nothing to step from without a year before (« 2025 : 0 kWh → 2026 »)
  if (win) drawWaterfall(document.getElementById('report-waterfall')!, new Map([...changes].filter(([id]) => !both?.ids.has(id))), year, windowSuffix(win));
  // #722: the reviews of the season and of the year written by the AI, only with the meta's flag (lazy module)
  if (ds!.meta.has_bilan) void lazyCard(() => import('./review'), (m) => m.renderReviews(document.getElementById('report-review-zone'), year), { zone: 'report-review-zone', what: 'Bilan rédigé par l’IA' });
  // S-6.3: offer comparator and maximum power, lazy module (entry chunk budget)
  void lazyCard(() => import('./annual-share'), (m) => m.renderReportExtras(document.getElementById('report-extras'), year), { zone: 'report-extras', what: 'Comparateur d’offres' });
  // #127: kWh/m²/an against the DPE thresholds, hidden without any surface (lazy module)
  void lazyCard(() => import('./dpe'), (m) => m.renderDpe(document.getElementById('report-dpe-zone'), end), { zone: 'report-dpe-zone', what: 'Repère en kWh/m²/an' });
}

// ------------------------------------------------------------------ events
/** Print button. Returns true when the click belonged to this view. */
export function handleClick(btn: HTMLElement): boolean {
  if (btn.dataset.anonClose !== undefined) {
    closeAnonymised();
    rerender();
    document.getElementById('report-anon')?.focus(); // #1143: where the reader left from
    return true;
  }
  if (btn.id === 'report-anon') {
    // S-6.4: anonymised report for a third party, lazy module
    const asked = document.getElementById('view')?.dataset.page;
    void lazyAction(
      btn,
      () => import('./annual-share'),
      (m) => {
        const view = document.getElementById('view');
        if (!ds || !view || view.dataset.page !== asked) return; // #1144: not once locked, nor once the page is left
        anonymised = m.anonDefault(Number(btn.dataset.yearAnon));
        m.renderAnonymised(view, anonymised, (v) => (anonymised = v));
        view.querySelector<HTMLElement>('.anon-report h2')?.focus(); // #1146: the button is gone
      },
      'Rapport anonymisé',
    );
    return true;
  }
  if (btn.id !== 'print') return false;
  window.print();
  return true;
}

/** Year selector. Returns true when the change belonged to this view. */
export function handleChange(t: HTMLInputElement | HTMLSelectElement): boolean {
  if (t.dataset.set !== 'reportYear') return false;
  setState({ reportYear: Number(t.value) });
  return true;
}
