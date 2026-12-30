// Overview (v1.5 « Synthèse »), split up (#308, #311): « Consommation en détail » of Historique,
// data quality (the Linky cards are the Usages tab, views/meter.ts). Accueil itself is views/home.ts.
import {
  type Category,
  type DayRecord,
  addDays,
  measuredValues,
  aggregate,
  bucketLabel,
  minusYears,
  totalsBy,
} from '../aggregate';
import { ds, setState, state } from '../app';
import { type Series, barChart } from '../charts';
import { OTHER, activeRooms, avgPrice, catColor, esc, eurOf, firstDay, fmtKwh, lastDay, nf0, roomColor, roomGroup, roomName, seg, table, tableToggle, UNMEASURED, UNMEASURED_CELL } from '../ui';
import { rangeLabel, usageLabel } from '../glossary';
import { periodBar } from '../components';
import { HISTORY_FIXED, historyPeriod } from '../period-default';
import { yearGranularityAllowed } from '../history';
import { countedHtml } from './counted';
import { chartMarks, cutDays, cutDaysIn, uncertainDays } from './quality';
import { INCOMPLETE, bucketMarks, bucketRange, cutText } from '../periods';
import { roomSpans } from '../checks';
import { stoppedRooms } from './offline-rooms';
import { html } from '../trusted';
import { ENERGY_ONLY, EUROS_NOTE } from '../synthese';

/** The years of the data, the latest first. */
const yearsDown = () => ds!.meta.years.slice().reverse().map(String);

/** The periods of « Consommation en détail », shortest first (the swipe of main.ts goes through each year). */
export function historyPeriods(): [string, string][] {
  const [d30, m12, all] = HISTORY_FIXED;
  return [d30, m12, ...yearsDown().map((y) => [y, y] as [string, string]), all];
}

/** The period shown: the remembered one, or the default of Historique (D115, period-default.ts). */
const shownPeriod = () => historyPeriod(state.period, ds!.meta.years);

/** Its days, never before the first one of the data: months not collected are no months at 0 kWh. */
function periodRange(): [string, string] {
  const last = lastDay();
  const first = firstDay();
  const since = (from: string) => (from > first ? from : first);
  const p = shownPeriod();
  if (p === 'all') return [first, last];
  if (p === '12m') return [since(addDays(minusYears(last), 1)), last];
  if (p === '30d') return [since(addDays(last, -29)), last];
  return [since(`${p}-01-01`), `${p}-12-31` < last ? `${p}-12-31` : last];
}

/**
 * #736: the filter bar of « Consommation en détail » (periodBar): 30 jours · 12 mois · Année · Tout
 * on one line, « Année » being the year chosen (the latest by default); the year itself, the usage,
 * the granularity and the detail are folded under « Filtres », which says them. Left aside: every
 * year as a segment (two rows at 390 px from three years on), the old list of periods. Outside a
 * yearly period, the list shows no year (#834).
 */
function exploreBar(period: string, gran: string, yearOk: boolean): string {
  const years = yearsDown();
  const year = /^\d{4}$/.test(period) ? period : years[0];
  const [d30, m12, all] = HISTORY_FIXED;
  const options: [string, string][] = [d30, m12, ...(year ? [[year, 'Année'] as [string, string]] : []), all];
  const cats: [string, string][] = [['all', 'Tout'], ['heating', usageLabel('heating')], ['water_heater', usageLabel('water_heater')]];
  const grans: [string, string][] = [['day', 'Jour'], ['week', 'Semaine'], ['month', 'Mois'], ...(yearOk ? [['year', 'An'] as [string, string]] : [])];
  const splits: [string, string][] = [['category', 'Par usage'], ['room', 'Par pièce']];
  // #834: outside a yearly period no year is chosen: a first option « Choisir », selected and disabled, so the
  // list neither shows the latest year as chosen nor makes picking it a change that does nothing
  const blank = year === period ? '' : '<option value="" selected disabled>Choisir</option>';
  const label = (list: [string, string][], v: string) => list.find(([k]) => k === v)?.[1] ?? v;
  const summary = [year === period ? year : '', state.cat === 'all' ? '' : label(cats, state.cat), label(grans, gran), label(splits, state.split)].filter(Boolean).join(' · ');
  const body = `${
    years.length
      ? `<label class="select">Année <select data-set="period">${blank}${years.map((y) => `<option value="${y}" ${y === period ? 'selected' : ''}>${y}</option>`).join('')}</select></label>`
      : ''
  }${seg('cat', state.cat, cats, 'Usage')}${seg('gran', gran, grans, 'Granularité')}${seg('split', state.split, splits, 'Détail')}`;
  return periodBar({ screen: 'historique', value: period, options, more: { summary, body } });
}

/**
 * #308 / #311: the v1.5 « Synthèse » cards, spread over the new pages: « explore » (Historique:
 * « Consommation en détail », any period, usage, granularity, by usage or by room, the values).
 * Accueil (verdict, tiles, budget, alerts…) is views/home.ts; the quality card, État des données (pages.ts). #386: the 12-month tile left
 * Historique (a third period on the screen; Accueil has « 12 mois »).
 */
export function renderOverview(view: HTMLElement, records: DayRecord[]) {
  const [from, to] = periodRange();
  const split = state.split;
  // #306: « An » only over whole years; over a sliding window the months are shown instead
  const period = shownPeriod();
  const yearOk = yearGranularityAllowed(period);
  const gran = state.gran === 'year' && !yearOk ? 'month' : state.gran;
  const byCat = totalsBy(records, from, to, (r) => r.cat);
  const periodTotal = [...byCat.values()].reduce((a, b) => a + b, 0);
  const shares = (['heating', 'water_heater'] as Category[])
    .filter((c) => byCat.get(c))
    .map((c) => ({ c, v: byCat.get(c)!, p: (byCat.get(c)! / periodTotal) * 100 }));
  // #1190: « Chambres » uses 0 once every bedroom is switched off, not from the first one (the others are then only not measured)
  const stops = new Map(stoppedRooms().map((s) => [s.room, s.from] as const));
  // the rooms behind each series, and all of them; not one reading over days they are all switched off on purpose is a real 0
  const seriesOf = (r: DayRecord): string => (split === 'category' ? r.cat : roomGroup(r.room));
  const spans = roomSpans(records);
  const shownRooms = new Set(spans.keys());
  // a room is only waited for from its first reading on; gone before the period, it has no column there and says nothing of the others
  const awaited = (room: string, end: string) => spans.get(room)!.first <= end && (!byCat.size || spans.get(room)!.last >= from);
  const allOff = (rooms: Iterable<string>, start: string, end: string) => {
    const expected = [...rooms].filter((k) => awaited(k, end));
    return expected.length > 0 && expected.every((k) => (stops.get(k) ?? '9999') <= start);
  };
  // not one reading in the period: « non mesuré », unless all that is shown was switched off on purpose (it used 0)
  const none = !byCat.size && !allOff(shownRooms, from, to);
  const periodEur = none ? '' : eurOf(records, from, to);
  view.innerHTML = html`
  <section class="card" id="explore-card">
    <div class="card-head">
      <h2>Consommation en détail <small class="muted">kWh</small></h2><span class="card-period">${esc(rangeLabel(from, to))}</span>
    </div>
    ${exploreBar(period, gran, yearOk)}
    <p class="period-total"><strong>${none ? UNMEASURED : fmtKwh(periodTotal)}</strong>${!none && uncertainDays(records, new Set(), from, to).size ? ` <small class="muted">${INCOMPLETE}</small>` : ''} ${periodEur ? `· ${periodEur} ${ENERGY_ONLY}` : ''}${estimatedNote(records, from, to)}</p>
    ${
      shares.length > 1
        ? `<div class="share" aria-hidden="true">${shares
            .map((s) => `<span style="flex:${s.p};background:${catColor(s.c)}"></span>`)
            .join('')}</div><p class="share-legend">${shares
            .map((s) => `<span><i style="background:${catColor(s.c)}"></i>${usageLabel(s.c)} ${nf0.format(s.p)} % · ${fmtKwh(s.v)}</span>`)
            .join('')}</p>`
        : ''
    }
    <div class="chart" id="main-chart" role="img" aria-label="Consommation par période"></div>
    <div id="main-table"></div>
    ${countedHtml(false, periodEur ? EUROS_NOTE : '')}
  </section>`;

  const set = aggregate(records, from, to, gran, seriesOf);
  const roomsOf = new Map<string, Set<string>>();
  for (const r of records) {
    const k = seriesOf(r);
    const rooms = roomsOf.get(k) ?? roomsOf.set(k, new Set()).get(k)!;
    for (const p of r.parts ?? [r]) rooms.add(p.room);
  }
  const ranges = set.keys.map((k) => bucketRange(k, gran)).map(([a, b]) => [a > from ? a : from, b] as const);
  const order =
    split === 'category'
      ? (['heating', 'water_heater'] as string[]).filter((k) => set.groups.has(k))
      : [...activeRooms().map((r) => r.id), OTHER].filter((k) => set.groups.has(k));
  const ser: Series[] = order.map((k) => ({
    name: split === 'category' ? usageLabel(k as Category) : roomName(k),
    color: split === 'category' ? catColor(k as Category) : roomColor(k),
    // #570: a bucket without its measure is no 0; rooms all switched off on purpose before it did use 0
    data: measuredValues(set, k, (v) => Math.round(v * 10) / 10).map((v, i) => (v === null && allOff(roomsOf.get(k)!, ...ranges[i]) ? 0 : v)),
  }));
  const labels = set.keys.map((k) => bucketLabel(k, gran));
  // #297: partial buckets hatched, buckets with estimated or lost days paler, both explained in the tooltip
  const marks = chartMarks(records, set.keys, from, to);
  // #386: by usage, the share line above already names the two colours (no second legend)
  const ownLegend = split === 'category' && shares.length > 1;
  barChart(document.getElementById('main-chart')!, { labels, series: ser, stacked: true, price: avgPrice(records), zoom: labels.length > 60, ...marks, ...(ownLegend ? { legend: false } : {}) });
  // #570: a period that holds days without any reading writes « incomplet » by its total; a usage
  // or a room without any reading in it writes « non mesuré » (UNMEASURED_CELL), never 0
  const lo = firstDay() > from ? firstDay() : from;
  const hi = lastDay() < to ? lastDay() : to;
  const lost = bucketMarks(set.keys, gran, lo, hi, uncertainDays(records, new Set(), lo, hi));
  document.getElementById('main-table')!.innerHTML = html(tableToggle(
    table(
      ['Période', ...ser.map((s) => s.name), 'Total'],
      labels
        .map((l, i) => {
          // not one reading: the total is the 0 of the rooms switched off, or is not measured when another was not
          if (!order.some((k) => set.seen.get(k)?.[i]) && !allOff(shownRooms, ...ranges[i])) return [esc(l), ...ser.map((s) => s.data[i] ?? UNMEASURED_CELL), UNMEASURED_CELL];
          const sum = ser.reduce((a, s) => a + (s.data[i] ?? 0), 0);
          return [esc(l), ...ser.map((s) => s.data[i] ?? UNMEASURED_CELL), lost[i].uncertain ? `${nf0.format(sum)} <small class="muted">${INCOMPLETE}</small>` : sum];
        })
        .reverse(),
    ),
  ));
}

function estimatedNote(records: DayRecord[], from: string, to: string) {
  const n = uncertainDays(records, ds!.estimated, from, to).size;
  const cuts = cutText(cutDaysIn(from, to), cutDays()); // #394
  return `${n ? ` <a class="muted" href="#etat" title="Jours estimés à partir du total mensuel ou perdus chez Intuis : voir « État des données ».">· ${n} jour${n > 1 ? 's' : ''} estimé${n > 1 ? 's' : ''} ou manquant${n > 1 ? 's' : ''}</a>` : ''}${
    cuts ? ` <a class="muted" href="#etat" id="cut-note" title="Journal des incidents : voir « État des données ».">· ${esc(cuts)}</a>` : ''
  }`;
}

/** Returns true when the change belonged to this view. */
export function handleChange(t: HTMLInputElement | HTMLSelectElement): boolean {
  if (t.dataset.set !== 'period') return false;
  setState({ period: t.value });
  return true;
}
