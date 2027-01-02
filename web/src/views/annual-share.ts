// Annual report extras, loaded with import() from views/report.ts (nothing here weighs on
// the entry chunk):
// - S-6.3: offer comparator and maximum power (Linky) of the report year;
// - S-6.4: anonymised report for a third party (pseudonyms, no names, ids, hourly data or station).
import { type DayRecord, MONTHS_SHORT, monthlyByYear, total } from '../aggregate';
import { type AnonReport, anonReportHtml, leaks } from '../anon';
import { daySplits, offPeakShares, roomDeltas } from '../analysis';
import { activeRooms, ds } from '../app';
import { cssVar, disposeAll } from '../charts';
import { periodAt } from '../offers';
import { offersForYear, offersSectionHtml, pmaxForYear, pmaxSectionHtml } from '../report-sections';
import { contracts, costOf, esc, firstDay, lastDay, offCol, yearColor } from '../ui';
import { html } from '../trusted';
import { leaseWindow, tenant } from '../tenant';
import { alertHtml } from '../components';
import { localDay } from '../glossary';
import { coldTotal, comparedCold } from '../dju';
import { unmeasuredIn } from '../room-offline';
import { coveredYear, monthKeys } from '../periods';
import { daysReadNote, monthsChart, partlyNote, roomLines, yearComparison } from './report';

/** S-6.3: HTML of the two sections (offers, maximum power) for the report year. */
export function extrasHtml(year: number): string {
  if (tenant().on) return ''; // S-12.6: offers and Linky power assume the holder's contract and meter
  const d = ds!;
  const kvaAt = (day: string) => periodAt(contracts(), day)?.kva ?? null;
  let offers = null;
  if (d.offers.size && d.tempo.rows.length) {
    const off = offCol();
    const linky = d.linky.size ? d.linky : null;
    offers = offersForYear(year, {
      splits: daySplits(d.records, d.tariffs, off, offPeakShares(d.tariffs, off), linky),
      kvaAt: (day) => kvaAt(day) ?? 9,
      base: d.offers.get('edf-trv-base') ?? [],
      hphc: d.offers.get('edf-trv-hphc') ?? [],
      tempo: d.tempo.rows,
      tempoDays: d.tempo.days,
      scope: linky ? 'logement' : 'chauffage',
    });
  }
  return offersSectionHtml(offers) + pmaxSectionHtml(d.pmax.size ? pmaxForYear(d.pmax, year, kvaAt) : null);
}

/** S-6.3: fill the placeholder of the full report. */
export function renderReportExtras(el: HTMLElement | null, year: number) {
  if (el && ds) el.innerHTML = html(extrasHtml(year));
}

const cellsOf = ({ now, before, change, mark }: ReturnType<ReturnType<typeof roomLines>['line']>) => ({ cells: { now, before }, compared: change, mark });

/** Everything the anonymised report shows, as figures and pseudonymisable ids only. */
/** S-12.6: the lease of a tenant, clipped to the archive, or null. */
const lease = () => (tenant().on ? leaseWindow(tenant(), firstDay(), lastDay()) : null);

/** S-12.6: a tenant with a known lease gets the lease report first. */
export const anonDefault = (year: number): number | 'lease' => (lease() ? 'lease' : year);

function anonData(choice: number | 'lease'): AnonReport {
  const d = ds!;
  const isLease = choice === 'lease' && lease() !== null;
  const covered = coveredYear(choice === 'lease' ? Number(lastDay().slice(0, 4)) : choice, firstDay(), lastDay());
  const { from, to } = isLease ? lease()! : covered;
  const year = Number(to.slice(0, 4));
  const all = d.records;
  const yr = all.filter((r) => r.day >= from && r.day <= to);
  // A lease is never compared with the days before it (another occupant, or none). A year is compared as the
  // full report compares it: the same window of both years, from the first day of data of the year before.
  const cmpYear = isLease ? null : yearComparison(year);
  const win = cmpYear?.win ?? null;
  const both = cmpYear?.both ?? null;
  const prev = win ? all.filter((r) => r.day >= win.prevFrom && r.day <= win.prevTo) : [];
  const sum = (rs: DayRecord[], cat?: string) => rs.reduce((s, r) => s + (!cat || r.cat === cat ? r.kwh : 0), 0);
  const byDay = new Map<string, number>();
  for (const r of yr) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.kwh);
  const peak = [...byDay].reduce<{ day: string; kwh: number } | null>((b, [day, kwh]) => (!b || kwh > b.kwh ? { day, kwh } : b), null);
  const deltas = roomDeltas(isLease ? yr : all, from, to);
  const cmp = win && both ? { now: total(both.records, win.from, win.to), before: total(both.records, win.prevFrom, win.prevTo) } : null;
  const shown = activeRooms().filter((r) => deltas.has(r.id));
  const lines = cmpYear && win ? roomLines(cmpYear) : null; // the lines of the full report
  /** #1241: with nothing to compare, a water heater without any reading in the period is not measured, as the tile says. */
  const unread = (r: { id: string; category: string }) => (r.category === 'water_heater' && unmeasuredIn(all.filter((x) => x.room === r.id), from, to) ? { cells: { now: null, before: null } } : {});
  const partly = lines ? partlyNote(shown.map((r) => lines.line(r.id))) : '';
  const span = (win?.cut && win.label) || '';
  const missing = both?.names.length ? 'hors pièces sans assez de relevés les deux années' : '';
  const heatNow = sum(yr, 'heating');
  const first = yr[0]?.day ?? from;
  return {
    year,
    years: d.meta.years,
    from: first > from ? first : from,
    to,
    total: sum(yr),
    prevTotal: sum(prev),
    compared: cmp,
    comparedNote: both ? [missing, both.days].filter(Boolean).join(' · ') : '',
    tableNote: [daysReadNote(both, span) || (span && `Tableau ${span} : les mêmes jours des deux années.`), missing && `Évolution ${missing}.`, partly].filter(Boolean).join(' '),
    heating: heatNow,
    water: unmeasuredIn(all.filter((r) => r.cat === 'water_heater'), from, to) ? null : sum(yr, 'water_heater'),
    cost: costOf(all, isLease ? from : covered.covFrom, to, true), // #1222: as the full report
    dju: d.weather ? coldTotal(d.weather, isLease ? from : covered.covFrom, to) : null, // the cold of the whole period, whatever the days compared
    coldCompared: d.weather && win ? comparedCold(d.weather, win.from, win.to, win.cut) : null,
    window: win?.cut ? win.label : null,
    noYearBefore: !isLease && !win,
    climate: cmpYear?.climate ?? null,
    peak,
    rooms: shown.map((r) => ({ id: r.id, category: r.category, now: deltas.get(r.id)!.now, before: deltas.get(r.id)!.before, ...(lines ? cellsOf(lines.line(r.id)) : unread(r)) })),
    estimated: [...d.estimated].some((k) => (isLease ? k.slice(-10) >= from && k.slice(-10) <= to : k.slice(-10).startsWith(String(year)))),
    sources: ['Intuis', d.weather ? `météo ${d.meta.weather_source === 'netatmo' ? 'station Netatmo (extérieur)' : 'Open-Meteo'}` : '', (d.linky.size || d.pmax.size) && !tenant().on ? 'compteur Linky' : '']
      .filter(Boolean)
      .join(', '),
    generated: localDay(),
    extras: extrasHtml(year),
    lease: isLease,
    leaseChoice: lease() !== null,
  };
}

/** Names and ids that must never appear in the anonymised report. */
function secrets(): string[] {
  const d = ds!;
  return [
    d.meta.home.name,
    d.meta.home.id,
    ...d.meta.rooms.flatMap((r) => [r.id, r.name]),
    ...Object.entries(d.station?.modules ?? {}).flatMap(([id, m]) => [id, m.name]),
  ];
}

/** S-6.4: replace the content of the report view with the anonymised report. */
export function renderAnonymised(view: HTMLElement, year: number | 'lease', chosen: (year: number | 'lease') => void) {
  disposeAll(view);
  const data = anonData(year);
  const markup = anonReportHtml(data);
  const found = leaks(markup.replace(/<[^>]+>/g, ' '), secrets());
  if (found.length) {
    // Belt and braces: the report is built from pseudonyms only, but never show a leak.
    view.innerHTML = html`<section class="card report no-print">${alertHtml('bad', `Rapport anonymisé non affiché : il contiendrait « ${esc(found.join(' », « '))} ». Renommez la pièce ou le logement concerné, ou signalez-le.`)}<button type="button" class="link" data-anon-close>Rapport complet</button></section>`;
    return;
  }
  view.innerHTML = html(markup);
  const chart = view.querySelector<HTMLElement>('#anon-chart')!;
  if (data.lease) {
    // S-12.6: the months of the lease only
    const months = new Map<string, number>();
    for (const r of ds!.records) if (r.day >= data.from && r.day <= data.to) months.set(r.day.slice(0, 7), (months.get(r.day.slice(0, 7)) ?? 0) + r.kwh);
    const keys = [...months.keys()].sort();
    monthsChart(
      chart,
      keys.map((k) => `${MONTHS_SHORT[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`),
      [{ name: 'Bail', color: cssVar('--series-measure'), keys, raw: keys.map((k) => months.get(k)!) }],
      data,
      null,
    );
  } else {
    const y = data.year;
    const m = monthlyByYear(ds!.records);
    monthsChart(
      chart,
      MONTHS_SHORT,
      [y - 1, y].filter((v) => m.has(v)).map((v) => ({ name: String(v), color: yearColor(v), keys: monthKeys(v), raw: m.get(v)! })),
      { from: firstDay(), to: lastDay() },
      null,
    );
  }
  view.querySelector<HTMLSelectElement>('[data-anon-year]')!.addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    const next = v === 'lease' ? 'lease' : Number(v);
    chosen(next);
    renderAnonymised(view, next, chosen);
  });
}
