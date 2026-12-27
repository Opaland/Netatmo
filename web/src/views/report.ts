// Printable annual report ("Rapport annuel").
import { type Category, type DayRecord, MONTHS_SHORT, minusYears, monthlyByYear, pctChange } from '../aggregate';
import { climateChange, djuBetween, fitSeason, roomDeltas, signaturePoints } from '../analysis';
import { djuMethodText } from '../dju';
import { ds, setState, state } from '../app';
import { barChart } from '../charts';
import { uncertainDays } from '../checks';
import { cutDays } from './quality';
import { measuredOnBoth, roomNamesOf, stoppedIn, stoppedSince } from './offline-rooms';
import { offlineText, runStart, unmeasuredIn } from '../room-offline';
import { WITH_SUBSCRIPTION } from '../synthese';
import { bucketMarks, monthKeys, monthsCovered, shortDate, windowSuffix, yoyCaveat, yoyWindow } from '../periods';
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
import { woodIn } from '../wood';
import { verdictWood } from './wood-state';
import { html } from '../trusted';
import { lazyAction, lazyCard } from '../lazy';

/**
 * #1006: radiators switched off on purpose on either side of the comparison (a stove…): their part
 * of the fall is that, not the household's effort. Nothing to say of a rise: a radiator switched off
 * makes none.
 */
function stoppedNote(from: string, to: string, change: number): string {
  if (change >= 0) return '';
  const off = [...new Map([...stoppedIn(minusYears(from), minusYears(to)), ...stoppedIn(from, to)].map((s) => [s.id, s])).values()].filter((s) => runStart(s.run) > minusYears(from)); // off all along: no change
  const why = off.every((s) => s.run.stopped?.reason === 'poele') ? 'd’un autre mode de chauffage' : 'de radiateurs arrêtés volontairement';
  return off.length ? ` Une partie vient ${why}, pas des réglages : ${esc(off.map((s) => `${s.name}, radiateur ${offlineText(s.run)}`).join(' ; '))}.` : '';
}

export function renderReport(view: HTMLElement) {
  const years = ds!.meta.years;
  const year = state.reportYear ?? years[years.length - 1];
  const all = ds!.records;
  const last = lastDay();
  const end = `${year}-12-31` < last ? `${year}-12-31` : last;
  const from = `${year}-01-01`;
  // #246, #297: what the data really covers (first year started late, year still running)
  const first = firstDay();
  const covFrom = first > from ? first : from;
  const months = monthsCovered(covFrom, end);
  const fullYear = covFrom === from && end === `${year}-12-31`;
  const uncertain = uncertainDays(all, ds!.estimated, first, last);
  // Year over year on the same window in both years (#297)
  const win = yoyWindow(year, first, last);
  const cmpFrom = win?.from ?? from;
  const cmpTo = win?.to ?? end;
  // #570: a room without any reading on one side (the water heater all of 2024, a radiator added
  // since) is left out of every change and named; its own line says « non mesuré », never 0
  const both = win ? measuredOnBoth(all, cmpFrom, cmpTo, win.prevFrom, win.prevTo) : null;
  // the estimated or missing days of what is compared (the rooms left out are said apart)
  const caveat = yoyCaveat(win, both?.names.length ? uncertainDays(both.records, ds!.estimated, first, last) : uncertain, { toDate: false, cuts: cutDays() });
  const comparable = both?.records ?? all;
  const unmeasured = both?.phrase ?? '';
  const unmeasuredHtml = unmeasured ? `<br><small class="muted">${esc(unmeasured)}</small>` : '';
  const yr = all.filter((r) => r.day >= from && r.day <= end);
  const cmp = comparable.filter((r) => r.day >= cmpFrom && r.day <= cmpTo);
  const prev = win ? comparable.filter((r) => r.day >= win.prevFrom && r.day <= win.prevTo) : [];
  const waterNone = unmeasuredIn(all.filter((r) => r.cat === 'water_heater'), from, end);
  const sum = (rs: DayRecord[], cat?: Category) => rs.reduce((s, r) => s + (!cat || r.cat === cat ? r.kwh : 0), 0);
  const tot = sum(yr);
  // the subscription is counted on the covered days only (not before the collection started)
  const cost = costOf(all, covFrom, end, true);
  const w = ds!.weather ? djuBetween(ds!.weather, cmpFrom, cmpTo) : null;
  const wPrev = ds!.weather && win ? djuBetween(ds!.weather, win.prevFrom, win.prevTo) : null;
  // #638: « à climat égal » by the one rule of Année par année and the anonymised report (null:
  // too mild a span, or no heating the year before: the line is left out, never « +∞ % »)
  const equal = w && wPrev ? climateChange(comparable, ds!.weather!, cmpFrom, cmpTo, stoppedSince()) : null;
  const climate = equal?.change ?? null;
  const deltas = roomDeltas(all, cmpFrom, cmpTo);
  const ranked = roomDeltas(all, from, end);
  const roomsSorted = activeRooms()
    .filter((r) => deltas.has(r.id))
    .sort((a, b) => (ranked.get(b.id)?.now ?? 0) - (ranked.get(a.id)?.now ?? 0));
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
  const sigSeason = ds!.weather ? signaturePoints(all, ds!.weather) : null;
  const fit = sigSeason?.get(`${year - 1}-${year}`) ? fitSeason(sigSeason.get(`${year - 1}-${year}`)!) : null;
  // #1021: Historique → Froid counts the stove's wood by default, this line does not: said when the season had some
  const daily = fit ? verdictWood('all', null) : null;
  const stove = !!daily && woodIn(daily, `${year - 1}-09-01`, `${year}-08-31`).kwh > 0;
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
      <article class="kpi"><p class="t-tile">Consommation</p><p class="kpi-value">${fmtKwh(tot)}</p><p class="kpi-sub">${win ? delta(sum(cmp), sum(prev), `vs ${year - 1}${fullYear ? '' : ' à date'}`) : delta(tot, 0)}${unmeasuredHtml}${caveatHtml}</p></article>
      ${
        cost !== null && months > 0
          ? `<article class="kpi"><p class="t-tile">Coût estimé (${WITH_SUBSCRIPTION})</p><p class="kpi-value">${fmtEur(cost)}</p><p class="kpi-sub">${months < 1 ? `du ${shortDate(covFrom)} au ${shortDate(end)}` : `${fmtEur(cost / months)} par mois en moyenne`}${
              fullYear || months < 1 ? '' : ` <small class="muted">sur ${nf1(months)} mois (du ${shortDate(covFrom)} au ${shortDate(end)})</small>`
            }</p></article>`
          : ''
      }
      ${waterNone ? `<article class="kpi"><p class="t-tile">Chauffage / chauffe-eau</p><p class="kpi-value">${fmtKwh(sum(yr, 'heating'))}</p><p class="kpi-sub">chauffage seul : chauffe-eau non mesuré en ${year}</p></article>` : `<article class="kpi"><p class="t-tile">Chauffage / chauffe-eau</p><p class="kpi-value">${nf0.format((sum(yr, 'heating') / Math.max(tot, 1)) * 100)} % / ${nf0.format((sum(yr, 'water_heater') / Math.max(tot, 1)) * 100)} %</p><p class="kpi-sub">${fmtKwh(sum(yr, 'heating'))} · ${fmtKwh(sum(yr, 'water_heater'))}</p></article>`}
      ${w && wPrev ? `<article class="kpi"><p class="t-tile">Rigueur de l'hiver (degrés-jours)</p><p class="kpi-value">${nf0.format(w.dju)}</p><p class="kpi-sub">${delta(w.dju, wPrev.dju, "de froid vs l'hiver précédent")}</p></article>` : ''}
    </div>
    <h3>Faits marquants</h3>
    <ul class="facts">
      <li>Empreinte carbone : <strong>≈ ${fmtCo2(tot * co2Factor())}</strong> (${fmtKwh(tot)} × ${fmtFactor(co2Factor())}, ${co2Factor() === CO2_DEFAULT ? esc(CO2_SOURCE) : 'facteur choisi par le foyer'}).</li>
      ${peak.d ? `<li>Jour le plus consommateur : <strong>${longDate(peak.d)}</strong> (${fmtKwh(peak.v)}).</li>` : ''}
      ${roomsSorted[0] ? `<li>Pièce la plus consommatrice : <strong>${esc(roomsSorted[0].name)}</strong> (${fmtKwh(ranked.get(roomsSorted[0].id)?.now ?? 0)}).</li>` : ''}
      ${climate !== null ? `<li>À climat égal, le chauffage a évolué de <strong>${pct(climate)}</strong> par degré-jour par rapport à ${year - 1}${equal!.kept < equal!.total ? `, sur les ${equal!.kept} jours relevés les deux années` : ''}${equal!.out.size ? `, hors ${esc(roomNamesOf(equal!.out))} (trop de jours sans relevé)` : ''}.${stoppedNote(cmpFrom, cmpTo, climate)}</li>` : ''}
      ${fit ? `<li>Signature de la saison ${year - 1}–${year} : <strong>${(-fit.slope).toFixed(2).replace('.', ',')} kWh</strong> de plus par jour pour chaque degré en moins dehors${stove ? ', radiateurs seuls, sans le bois du poêle' : ''}.</li>` : ''}
      ${[...ds!.estimated].some((k) => k.slice(-10).startsWith(String(year))) ? `<li class="muted">Certains jours de ${year} ont été reconstitués à partir des totaux mensuels du serveur (jours estimés).</li>` : ''}
    </ul>
    ${ds!.meta.has_bilan ? '<div id="report-review-zone"></div>' : ''}
    <h3>Mois par mois</h3>
    <div class="chart" id="report-chart" role="img" aria-label="Consommation mensuelle comparée à l'année précédente"></div>
    <h3>Par pièce</h3>
    ${win ? '<div class="chart" id="report-waterfall" role="img" aria-label="Évolution par pièce"></div>' : ''}
    ${win?.label ? `<p class="hint muted">Comparaison sur la même période des deux années : ${esc(win.label)}.${caveat.includes('jour') ? ` ${esc(caveat)}.` : ''}</p>` : caveat ? `<p class="hint muted">${esc(caveat)} : l'évolution en est faussée.</p>` : ''}
    ${unmeasured ? `<p class="hint muted">Évolution ${esc(unmeasured)} : « non mesuré » n’est pas 0.</p>` : ''}
    ${table(
      ['Pièce', `${year} kWh`, `${year - 1} kWh`, 'Évolution'],
      roomsSorted.map((r) => {
        const d = deltas.get(r.id)!;
        const off = both?.ids.has(r.id) ?? false;
        const pc = off ? null : pctChange(d.now, d.before);
        const mine = all.filter((x) => x.room === r.id);
        const cell = (f: string, t: string, v: number) => (off && unmeasuredIn(mine, f, t) ? UNMEASURED_CELL : v);
        return [esc(r.name), cell(cmpFrom, cmpTo, d.now), win ? cell(win.prevFrom, win.prevTo, d.before) : '—', pc === null ? '—' : pct(pc)];
      }),
    )}
    <div id="report-extras"></div>
    <div id="report-dpe-zone"></div>
    <p class="hint muted">Rapport généré le ${longDate(localDay())} par l'application Historique énergie. Données Intuis${ds!.weather ? ', météo ' + (ds!.meta.weather_source === 'netatmo' ? 'station Netatmo' : 'Open-Meteo') : ''}${ds!.linky.size ? ', compteur Linky' : ''}.${w && wPrev ? ` Degrés-jours : ${esc(djuMethodText(ds!.meta.weather_source))}.` : ''}</p>
  </section>`;
  const m = monthlyByYear(all);
  barChart(document.getElementById('report-chart')!, {
    labels: MONTHS_SHORT,
    series: [year - 1, year]
      .filter((y) => m.has(y))
      .map((y) => {
        // #297: partial months and months with estimated or lost days, hatched with a note
        const marks = bucketMarks(monthKeys(y), 'month', first, last, uncertain);
        return {
          name: String(y),
          color: yearColor(y),
          data: m.get(y)!.map((v) => (v === null ? null : Math.round(v))),
          raw: m.get(y)!,
          notes: marks.map((k) => k.note),
          marks: marks.map((k) => k.partial || k.uncertain > 0),
        };
      }),
    stacked: false,
    price: avgPrice(),
  });
  // #743: the months drawn, one column per year (the rooms have their table below)
  const shown = [year - 1, year].filter((y) => m.has(y));
  chartValues(
    document.getElementById('report-chart')!,
    ['Mois', ...shown.map((y) => `${y} (kWh)`)],
    MONTHS_SHORT.map((label, i) => [esc(label), ...shown.map((y) => m.get(y)![i] ?? '—')]),
  );
  // #570: the rooms not measured on both sides are no step of the waterfall (named above it)
  if (win) drawWaterfall(document.getElementById('report-waterfall')!, new Map([...deltas].filter(([id]) => !both?.ids.has(id))), year, windowSuffix(win));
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
  if (btn.id === 'report-anon') {
    // S-6.4: anonymised report for a third party, lazy module
    void lazyAction(btn, () => import('./annual-share'), (m) => m.renderAnonymised(document.getElementById('view')!, m.anonDefault(Number(btn.dataset.yearAnon))), 'Rapport anonymisé');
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
