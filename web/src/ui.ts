// Helpers shared by several views: formatting, HTML fragments, colours, rooms, costs.
import { type Category, type DayRecord, addDays, applyFilter, minusYears, pctChange } from './aggregate';
import { type PriceAt, energyCost, energyCostTrve, hasPrices, offPeakColumn, offPeakShares, subscriptionCost, subscriptionTrve, trveAt } from './analysis';
import { type State, activeRooms, ds, onLock, rawRooms, state } from './app';
import { cssVar, escapeHtml as esc, waterfallChart } from './charts';
import { type ResolvedContract, resolveContract } from './contract';
import { type ContractPeriod, periodAt, periodPriced } from './offers';
import { type HcHp, flatPrice, hcHp, manualHcHp, manualPriceAt } from './pricing';
import { comparison, seg } from './components';
import { NO_REFERENCE, dayLong, localDay, signedPct, withUnit } from './glossary';
import { effectiveMapping, isOutdoor as outdoorModule } from './comfort';
import type { Station } from './data';
import { tenant } from './tenant';
import { html } from './trusted';

export { esc };
export { fmt1 } from './glossary';
export { downloadBlob } from './download';
export { fmtKwh } from './charts';

// ------------------------------------------------------------------ formatting
export const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
/** Small means (kWh per hour) in a values table (#743): 0,12, not 0. */
export const nf2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
/** #570: a cell for a device or usage without any reading there (unmeasuredIn): one word, never 0 nor a bare « — ». */
export const UNMEASURED = 'non mesuré';
export const UNMEASURED_CELL = `<small class="muted">${UNMEASURED}</small>`;
/** Signed, rounded percentage without "-0" (glossary.ts, #315). */
export const pct = signedPct;
export const fmtEur = (v: number) => withUnit(nf0.format(v), '€');

/** « 1er août 2026 » (#299: one date format, glossary.ts). */
export const longDate = (day: string) => dayLong(day);

/**
 * Year-over-year change with its reference always written out (#310 review rule): « ▼ −16 %
 * vs nov. 2025 au 8 ». `vs` comes from glossary.vsLabel(); arrow + word, never colour alone.
 */
export const delta = (now: number, before: number, vs = "vs l'an dernier") => comparison(pctChange(now, before), vs, { none: NO_REFERENCE });

// ------------------------------------------------------------------ HTML fragments
export { seg };

/**
 * A table of figures. `stack` (#914): under 600 px each row reads as a card, every cell under the
 * name of its column (`data-th`, style.css `.table-stack`), for the tables shown outside a fold
 * that scrolled sideways by several screens. The roles are written out: a row displayed as a
 * block loses them in some browsers. Not for hour-by-hour grids (a card of 14 lines per hour).
 */
export function table(head: string[], rows: (string | number)[][], numericFrom = 1, opts: { stack?: boolean } = {}) {
  const s = !!opts.stack;
  const role = (r: string) => (s ? ` role="${r}"` : '');
  const num = (i: number) => (i >= numericFrom ? ' class="num"' : '');
  // one box per value: as a card the cell is a flex line, and « 18,3 [18,1 ; 18,6] °C » stays one item
  const cell = (c: string | number, wrap: boolean) => {
    const v = typeof c === 'number' ? nf0.format(c) : c;
    return wrap ? `<span>${v}</span>` : v;
  };
  return `<div class="table-wrap${s ? ' table-stack' : ''}" tabindex="0"><table${role('table')}><thead${role('rowgroup')}><tr${role('row')}>${head.map((h, i) => `<th${num(i)}${role('columnheader')}>${esc(h)}</th>`).join('')}</tr></thead><tbody${role('rowgroup')}>${rows
    .map((r) => `<tr${role('row')}>${r.map((c, i) => `<td${num(i)}${s && i > 0 ? ` data-th="${esc(head[i] ?? '')}"` : ''}${role('cell')}>${cell(c, s && i > 0)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

/**
 * #594 (WCAG 2.4.11, focus not obscured): the focused element is never left under something
 * painted over it. One listener on the document (main.ts): every view, the lazy cards included.
 * - A table of `.table-wrap` scrolls sideways under its pinned first column (style.css), and the
 *   browser scrolls a focused field just enough to bring it to the edge of the scroller, which is
 *   under that column: the scroller is moved so that the field and its ring sit beside the pinned
 *   column (and under the pinned header row), and inside the right and bottom edges when there
 *   is room.
 * - The page: WebKit does not scroll to a field that is partly on screen, and leaves it under the
 *   fixed tab bar (Objectifs, the solar tool…); the page is moved by what the bar covers, read
 *   from the `scroll-padding` of the page (style.css), the one place that says it. An element
 *   taller than the screen (a stacked table, #914) whose visible part is mostly under the bar is
 *   brought up to its top.
 */
export function keepFocusClear(e: FocusEvent) {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  const cs = getComputedStyle(el);
  const ring = cs.outlineStyle === 'none' ? 0 : (parseFloat(cs.outlineWidth) || 0) + Math.max(0, parseFloat(cs.outlineOffset) || 0);
  besidePinned(el, ring);
  inPage(el, ring);
}

function inPage(el: HTMLElement, ring: number) {
  for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return; // the bars, a sheet: they do not scroll
  const page = getComputedStyle(document.documentElement);
  const top = (parseFloat(page.scrollPaddingTop) || 0) + ring;
  const bottom = window.innerHeight - (parseFloat(page.scrollPaddingBottom) || 0) - ring;
  const r = el.getBoundingClientRect();
  if (r.bottom > bottom && r.height <= bottom - top) window.scrollBy(0, r.bottom - bottom);
  else if (r.top < top) window.scrollBy(0, r.top - top);
  // taller than the room, its top low on screen: the middle of what shows is under the bar
  else if (r.height > bottom - top && (r.top + Math.min(r.bottom, window.innerHeight)) / 2 > bottom) window.scrollBy(0, r.top - top);
}

function besidePinned(el: HTMLElement, ring: number) {
  const wrap = el.closest<HTMLElement>('.table-wrap');
  const cell = el.closest('th, td');
  if (!wrap || !cell || !wrap.contains(cell)) return;
  const r = el.getBoundingClientRect();
  const w = wrap.getBoundingClientRect();
  const first = cell.parentElement?.firstElementChild;
  if (first && first !== cell) {
    const start = first.getBoundingClientRect().right + ring; // where the field may begin
    const end = w.left + wrap.clientLeft + wrap.clientWidth - ring; // and end (scroll bar excluded)
    if (r.left < start) wrap.scrollLeft -= start - r.left;
    else if (r.right > end) wrap.scrollLeft += Math.min(r.right - end, r.left - start); // never back under the column
  }
  // and between the pinned header row (or the top) and the bottom of the scroller: WebKit does not
  // scroll the table to a field below its bottom edge when the field is on screen (#614: at text
  // 200 %, a row of ⚙ Sources is taller than half the table)
  const head = cell.closest('tbody') ? wrap.querySelector('thead') : null;
  const top = (head ? head.getBoundingClientRect().bottom : w.top + wrap.clientTop) + ring;
  const bottom = w.top + wrap.clientTop + wrap.clientHeight - ring;
  if (r.top < top) wrap.scrollTop -= top - r.top;
  else if (r.bottom > bottom) wrap.scrollTop += Math.min(r.bottom - bottom, r.top - top); // never back under the header
}

/**
 * #484: a table whose every column matters, read as stacked cards: one card per row, its first
 * cell as title, the other cells under their column name (a definition list). Nothing hides
 * behind a horizontal scroll at 360 px or text 200 % (`.table-wrap` scrolls: fine for figures,
 * not for « ce qui est envoyé »). Cells are HTML already safe, as in table().
 */
export function cardTable(head: string[], rows: string[][], label: string) {
  return `<ul class="card-table" aria-label="${esc(label)}">${rows
    .map(
      ([title, ...cells]) =>
        `<li><p class="card-table-title">${title}</p><dl>${cells.map((c, i) => `<div><dt>${esc(head[i + 1])}</dt><dd>${c}</dd></div>`).join('')}</dl></li>`,
    )
    .join('')}</ul>`;
}

/**
 * #546: `.table-details` is only a look, shared with « Comment c’est calculé » and other folds.
 * The « Voir les valeurs » folds carry `data-values`, and only their toggle is the `showTables`
 * preference: one marker, written here and read by main.ts through `valuesFold()`.
 */
export function tableToggle(content: string, of = '') {
  return `<details class="table-details" data-values${of ? ` data-values-of="${esc(of)}"` : ''} ${state.showTables ? 'open' : ''}><summary>Voir les valeurs</summary>${content}</details>`;
}
export const valuesFold = (el: Element): el is HTMLDetailsElement => el instanceof HTMLDetailsElement && el.hasAttribute('data-values');

/**
 * #743 (design system, rule 4; WCAG 1.1.1): the values of a chart whose data is computed where it
 * is drawn, in the same « Voir les valeurs » fold as the others (tableToggle, table), placed right
 * after the chart and its « Réglages » button. Drawn again (a segment, a day picked), the fold of
 * that chart is replaced, not added; its open state follows `showTables` like every fold. The
 * label of a chart (role=img) gives a summary; this table gives the values.
 */
export function chartValues(chart: Element, head: string[], rows: (string | number)[][], numericFrom = 1) {
  const old = chart.parentElement?.querySelector(`:scope > details[data-values-of="${CSS.escape(chart.id)}"]`);
  old?.remove();
  // after « Réglages » (charts.ts) when it is there: the fold shares its line (style.css)
  const next = chart.nextElementSibling;
  const at = next instanceof HTMLElement && next.dataset.chartSettings !== undefined ? next : chart;
  at.insertAdjacentHTML('afterend', html(tableToggle(table(head, rows, numericFrom), chart.id)));
}

// ------------------------------------------------------------------ dates and filters
export function lastDay(): string {
  return ds!.meta.last_day ?? localDay();
}
export function firstDay(): string {
  return ds!.meta.first_day ?? lastDay();
}

export function filtered(): DayRecord[] {
  const cats = new Set<Category>(state.cat === 'all' ? ['heating', 'water_heater'] : [state.cat]);
  return applyFilter(ds!.records, { cats, rooms: state.rooms ? new Set(state.rooms) : null });
}

// ------------------------------------------------------------------ contract and costs
let resolved: { args: unknown[]; value: ResolvedContract } | null = null;
/** S-12.1: contract in force on this device (shared > local > default), memoised. */
export function contractInfo(): ResolvedContract {
  const args = [ds!.meta.contract, state.contracts, state.contractLocalEdit, firstDay(), state.kva];
  if (!resolved || resolved.args.some((a, i) => a !== args[i])) {
    resolved = { args, value: resolveContract(args[0], state.contracts, state.contractLocalEdit, firstDay(), state.kva) };
  }
  return resolved.value;
}
export function contracts(): ContractPeriod[] {
  return contractInfo().periods;
}
/**
 * #1223: the period in force today, never a change to come: what the screens call « en vigueur », « actuel ». The real
 * day (#1190): the readings stop the day before, and on the day of a change the old contract was still said. A day
 * already consumed keeps the contract of that day (priceAt).
 */
export const periodToday = (list: ContractPeriod[] = contracts()): ContractPeriod | null => periodAt(list, localDay());
/** A shared contract means the official tariffs, unless changed on this device. */
export function priceMode(): State['priceMode'] {
  if (tenant().on) return 'manual'; // S-12.6: the tenant's average price, never the holder's contract
  return contractInfo().source === 'shared' ? 'trve' : state.priceMode;
}
/** Regulated price row in force on that day, under the contract of that day. */
export function priceAt(day: string) {
  const c = periodAt(contracts(), day);
  return c ? trveAt(ds!.offers.get(c.offer) ?? [], c.kva, day) : null;
}
export const useTrve = () => priceMode() === 'trve' && ds!.offers.size > 0;
/** Manual prices; a tenant's average price applies to every kWh (S-12.6). */
const manualPrices = () => (tenant().on ? { ...state.prices, t1: null, t2: null } : state.prices);
/** #1221: an offer without a price list at that power has no price, as prices not typed. */
export const costAvailable = () => (useTrve() ? contracts().some((_, i, list) => periodPriced(list, i, ds!.offers)) : hasPrices(manualPrices()));
export function offCol(): 1 | 2 {
  const water = ds!.meta.rooms.filter((r) => r.category === 'water_heater').map((r) => r.id);
  return offPeakColumn(ds!.tariffs, water) ?? 2;
}
// #256: a cost depends on the records and on the price inputs only. Every input below keeps
// its identity until it changes (setState copies a changed `prices`, contractInfo() is
// memoised, setTenant() replaces the tenant object), so a change of identity empties the cache.
let priceDeps: unknown[] = [];
let costCache = new WeakMap<DayRecord[], Map<string, number | null>>();
let avgCache = new WeakMap<DayRecord[], { value: number | null }>();
// #232: nothing computed from the data survives the lock (priceDeps holds the dataset itself).
onLock(() => {
  resolved = null;
  priceDeps = [];
  costCache = new WeakMap();
  avgCache = new WeakMap();
});
function freshPrices() {
  const deps = [ds, contractInfo(), priceMode(), state.prices, tenant()];
  if (deps.some((d, i) => d !== priceDeps[i])) {
    priceDeps = deps;
    costCache = new WeakMap();
    avgCache = new WeakMap();
  }
}

/**
 * Energy cost of these records in [from, to], subscription prorated when asked (memoised per array).
 * #1221: null, never 0 €, when no day has a price (a period priced in part keeps its part).
 */
export function costOf(records: DayRecord[], from: string, to: string, withSub = false): number | null {
  freshPrices();
  let m = costCache.get(records);
  if (!m) costCache.set(records, (m = new Map()));
  const k = `${from}|${to}|${withSub}`;
  if (!m.has(k)) m.set(k, computeCost(records, from, to, withSub));
  return m.get(k)!;
}
/** One day at least with a price among those read, or in [from, to] when none was. */
function pricedIn(recs: DayRecord[], from: string, to: string): boolean {
  if (recs.length) return recs.some((r) => priceAt(r.day));
  for (let d = from; d <= to; d = addDays(d, 1)) if (priceAt(d)) return true;
  return false;
}
function computeCost(records: DayRecord[], from: string, to: string, withSub: boolean): number | null {
  if (!costAvailable()) return null;
  const recs = records.filter((r) => r.day >= from && r.day <= to);
  if (useTrve()) {
    if (!pricedIn(recs, from, to)) return null;
    const off = offCol();
    const c = energyCostTrve(recs, ds!.tariffs, priceAt, 0, off, offPeakShares(ds!.tariffs, off));
    return c.energy + (withSub ? subscriptionTrve(priceAt, 0, from, to) : 0);
  }
  const sub = withSub ? subscriptionCost(from, to, manualPrices()) : 0;
  return energyCost(recs, ds!.tariffs, manualPrices()) + sub;
}
export const eurOf = (records: DayRecord[], from: string, to: string) => {
  const c = costOf(records, from, to);
  return c === null ? '' : fmtEur(c);
};
/**
 * Average €/kWh (energy, no subscription) of these records over the last 12 months, for
 * estimates (projection, tooltips, verdict). #291: pass the filtered selection, so that the
 * water heater's off-peak kWh are not priced at the whole home's average. Memoised.
 */
export function avgPrice(records: DayRecord[] = ds!.records): number | null {
  freshPrices();
  const hit = avgCache.get(records);
  if (hit) return hit.value;
  const last = lastDay();
  const from = addDays(minusYears(last), 1);
  const recs = records.filter((r) => r.day >= from && r.day <= last);
  const kwh = recs.reduce((s, r) => s + r.kwh, 0);
  const c = computeCost(recs, from, last, false);
  const value = c === null || !kwh ? null : c / kwh;
  avgCache.set(records, { value });
  return value;
}

// #252: one price rule for the cards that price a kWh outside the day-by-day cost.
/** Off-peak / peak €/kWh that day under the price mode in force (official or shared contract, manual prices, tenant). */
export function hcHpAt(day: string): HcHp | null {
  const trve = useTrve();
  return hcHp({ trve, row: trve ? priceAt(day) : null, prices: state.prices, tenant: tenant().on, off: offCol() });
}
/** €/kWh of a consumption spread evenly over the day (16 h peak, 8 h off-peak): standby base load. */
export function flatPriceAt(day: string): number | null {
  const p = hcHpAt(day);
  return p ? flatPrice(p) : null;
}
/** Price row of each day: the regulated tariff of the contract, or the manual prices. */
export function dayPrices(): PriceAt {
  return useTrve() ? priceAt : manualPriceAt(manualHcHp(state.prices, offCol(), tenant().on));
}

/** Names of the two tariff columns, from the detected off-peak column. */
export function tariffNames(): [string, string] {
  const water = activeRooms().filter((r) => r.category === 'water_heater').map((r) => r.id);
  const off = offPeakColumn(ds!.tariffs, water);
  if (off === 2) return ['Heures pleines', 'Heures creuses'];
  if (off === 1) return ['Heures creuses', 'Heures pleines'];
  return ['Tarif 1', 'Tarif 2'];
}
/**
 * #435: the colour of a tariff column (1 or 2) of the readings, by its meaning: off-peak hours in
 * --tariff-offpeak, peak hours in --tariff-peak, never the colour of a room. Names unknown
 * (« Tarif 1 / 2 »): the first in the peak colour, the second in the off-peak one.
 */
export function tariffColor(col: 1 | 2): string {
  const [n1, n2] = tariffNames();
  const offPeak = (col === 1 ? n1 : n2) === 'Heures creuses' || (n1 === 'Tarif 1' && col === 2);
  return cssVar(offPeak ? '--tariff-offpeak' : '--tariff-peak');
}

// ------------------------------------------------------------------ colours and rooms
// #300 / #310: colours come from the design tokens. Orange and blue belong to the usages,
// iris to the years; rooms and other categorical series take the room palette.
const PALETTE = 8;
/** i-th colour of the categorical palette (never orange, blue or iris). */
export const series = (i: number) => cssVar(`--room-${(i % PALETTE) + 1}`);
export const catColor = (c: Category) => cssVar(c === 'water_heater' ? '--usage-water' : '--usage-heating');
/** Measured value (a single line), reference value (subscribed power, expected…). */
export const measureColor = () => cssVar('--series-measure');
export const referenceColor = () => cssVar('--series-reference');

export { activeRooms };
/**
 * #300: the colour follows the room — its place among the heating rooms of the house, in the
 * order of the data (never its rank among the rooms shown) — so a room keeps its colour with
 * or without the household view; « Chambres » takes the colour of its first bedroom.
 * Water-heater rooms wear the water colour. Past six heating rooms shown → « Autres pièces ».
 */
const SHOWN_ROOMS = 6;
function roomIndex(id: string): number {
  const heating = rawRooms().filter((r) => r.category === 'heating');
  const i = heating.findIndex((r) => r.id === id);
  if (i >= 0) return i;
  // a group of the household view: the first of its members (absent from the view)
  const shown = new Set(ds!.meta.rooms.map((r) => r.id));
  return Math.max(0, heating.findIndex((r) => !shown.has(r.id)));
}
function shownRank(id: string): number | null {
  const i = activeRooms()
    .filter((r) => r.category === 'heating')
    .findIndex((r) => r.id === id);
  return i >= 0 && i < SHOWN_ROOMS ? i : null;
}
export function roomColor(id: string) {
  const room = activeRooms().find((r) => r.id === id);
  if (room?.category === 'water_heater') return catColor('water_heater');
  if (id === OTHER) return cssVar('--usage-standby');
  return series(roomIndex(id));
}
/**
 * Heated room → station module, as Air et confort shows it (suggestion by name, or the link saved
 * by the user). One function for every view that colours or names a module by its room (#399).
 */
export function stationMapping(st: Station | null): Map<string, string> {
  if (!st) return new Map();
  const heating = activeRooms().filter((r) => r.category === 'heating');
  return effectiveMapping(heating, st.modules, state.roomModuleMap);
}
/**
 * #399: the colour of a station module follows its room, never its rank in the station: a module
 * linked to a heated room wears that room's colour (Salon is the same in Pièces and in Station
 * météo); the outdoor module the reference grey (drawn dashed by the caller, `isOutdoor`); an
 * indoor module tied to no room (« Cave ») the palette colours after the rooms of the house.
 */
export function moduleColor(st: Station, k: string): string {
  if (isOutdoor(st, k)) return referenceColor();
  const map = stationMapping(st);
  for (const [room, mod] of map) if (mod === k) return roomColor(room);
  const linked = new Set(map.values());
  const free = Object.keys(st.modules).filter((m) => !isOutdoor(st, m) && !linked.has(m));
  const rooms = rawRooms().filter((r) => r.category === 'heating').length;
  return series(rooms + Math.max(0, free.indexOf(k)));
}
/** The outdoor module (comfort.ts rule, read by key). */
export const isOutdoor = (st: Station, k: string) => !!st.modules[k] && outdoorModule(st.modules[k]);
export const OTHER = '__other__';
export const roomGroup = (id: string) =>
  activeRooms().find((r) => r.id === id)?.category === 'water_heater' || shownRank(id) !== null ? id : OTHER;
/** #300: years and seasons on the iris → grey ramp, the latest (year-0) in full colour. */
export function yearColor(y: number) {
  const years = ds!.meta.years;
  const age = years.indexOf(y) >= 0 ? years.length - 1 - years.indexOf(y) : 0;
  return cssVar(`--year-${Math.min(3, age)}`);
}
/**
 * #300 / #303: one style per heating season (Sept → Aug), shared by Historique and the
 * signature: the latest complete season in deep iris and thick, the one before in warm grey,
 * older ones in a further grey (#742: ≥ 3:1, no room left for paler); the season still running
 * dashed, in the colour of the newest.
 */
export function seasonStyle(start: number, current: number): { color: string; dashed: boolean; width: number } {
  if (start >= current) return { color: cssVar('--year-0'), dashed: true, width: 2 };
  const age = current - 1 - start;
  return { color: cssVar(`--year-${age === 0 ? 0 : age === 1 ? 1 : 3}`), dashed: false, width: age === 0 ? 3 : 2 };
}
export const roomName = (id: string) => (id === OTHER ? 'Autres pièces' : (ds!.meta.rooms.find((r) => r.id === id)?.name ?? id));

// ------------------------------------------------------------------ shared charts
/** Year-over-year change per room (rooms view and annual report); `suffix` names a partial window (#297). */
export function drawWaterfall(el: HTMLElement, deltas: Map<string, { now: number; before: number }>, year: number, suffix = '') {
  const rooms = activeRooms().filter((r) => deltas.has(r.id));
  const steps = rooms
    .map((r) => ({ name: r.name, delta: deltas.get(r.id)!.now - deltas.get(r.id)!.before }))
    .filter((s) => Math.abs(s.delta) >= 1)
    .sort((a, b) => b.delta - a.delta);
  const start = [...deltas.values()].reduce((s, d) => s + d.before, 0);
  waterfallChart(el, { startLabel: `${year - 1}${suffix}`, endLabel: `${year}${suffix}`, start, steps });
}

