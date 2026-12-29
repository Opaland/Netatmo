// « Mes gestes » (#808, D145): the household's dated actions (a setpoint lowered, an offer changed…)
// and what each one changed, measured. The measure is a before / after around the day of the
// action — the days after against as many days before — by the rules the other screens already
// use: the window of a marker (markerWindow, works.ts), what the home's signature expects of a day
// at its outdoor temperature (expectedKwh, forecast.ts: « à climat égal » for a few weeks, D146),
// the rooms measured on one side only left out of both (unmeasuredReasons).
// What is new here is the honesty of the answer: the change is set against what two neighbouring
// periods WITHOUT any action differed by in this home's own past (the noise), and under it the
// screen says « pas d'effet mesurable », never a gain.
// Pure: no DOM, no app state. views/mes-gestes.ts reads, saves (encrypted on this device) and draws.
import { type DayRecord, addDays, onWeather, ratioChange, rawRecords } from './aggregate';
import { type Fit, type TariffMap, type TrveRow, type Weather, energyCostTrve } from './analysis';
import { expectedKwh, forecastFit } from './forecast';
import { unmeasuredReasons } from './room-offline';
import { HEATING_DAY_BELOW, markerWindow } from './works';

export type ActKind = 'consigne' | 'chauffe-eau' | 'offre' | 'puissance' | 'radiateur' | 'autre';

/** The closed list of actions, in the order of the form. */
export const ACT_KINDS: Record<ActKind, string> = {
  consigne: 'Consigne baissée',
  'chauffe-eau': 'Chauffe-eau reprogrammé',
  offre: 'Offre changée',
  puissance: 'Puissance souscrite changée',
  radiateur: 'Radiateur rebranché ou réparé',
  autre: 'Autre',
};

/**
 * What a before / after can say of each action. An offer or a subscribed power changes the bill,
 * not the kWh; a radiator plugged back in has no reading before to compare with: those three are
 * noted and dated, not measured.
 */
export type Measure = 'chauffage' | 'eau';
export const ACT_MEASURE: Record<ActKind, Measure | null> = {
  consigne: 'chauffage',
  'chauffe-eau': 'eau',
  offre: null,
  puissance: null,
  radiateur: null,
  autre: 'chauffage',
};

export interface Act {
  id: string;
  /** YYYY-MM-DD: the first day « after ». */
  day: string;
  kind: ActKind;
  /** Free text, short; stays on this device. */
  note: string;
  /** Its measured result has been shown on the page (the Accueil then stops announcing it). */
  seen: boolean;
}

export const MAX_ACTS = 100;
export const MAX_ACT_NOTE = 80;
const ACT_ID = /^[a-z0-9]{1,12}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (d: unknown): d is string => typeof d === 'string' && DAY_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** The most recent first; the id on a tie, to stay stable. */
export const sortActs = (list: Act[]): Act[] => [...list].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** Clean what comes back from storage (never trusted blindly): real days, known kinds, unique ids. */
export function parseActs(v: unknown): Act[] {
  if (!Array.isArray(v)) return [];
  const out: Act[] = [];
  const ids = new Set<string>();
  for (const x of v as unknown[]) {
    if (out.length >= MAX_ACTS) break;
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id !== 'string' || !ACT_ID.test(o.id) || ids.has(o.id) || !realDay(o.day)) continue;
    ids.add(o.id);
    out.push({
      id: o.id,
      day: o.day,
      kind: typeof o.kind === 'string' && Object.hasOwn(ACT_KINDS, o.kind) ? (o.kind as ActKind) : 'autre',
      note: typeof o.note === 'string' ? o.note.trim().slice(0, MAX_ACT_NOTE).trim() : '',
      seen: o.seen === true,
    });
  }
  return sortActs(out);
}

/** An id no action of the list has (« g1 », « g2 »…). */
export function newActId(list: readonly Act[]): string {
  const ids = new Set(list.map((a) => a.id));
  let n = 1;
  while (ids.has(`g${n}`)) n++;
  return `g${n}`;
}

/** The list with this action added, or replaced when its id is known; null when the list is full. */
export function upsertAct(list: readonly Act[], act: Act): Act[] | null {
  const known = list.some((a) => a.id === act.id);
  if (!known && list.length >= MAX_ACTS) return null;
  return parseActs([...list.filter((a) => a.id !== act.id), act]);
}

/** « Consigne baissée — salon à 19 °C ». */
export const actName = (a: Pick<Act, 'kind' | 'note'>) => `${ACT_KINDS[a.kind]}${a.note ? ` — ${a.note}` : ''}`;

// ------------------------------------------------------------------ the measure

/** A result needs this many measured days on each side; the window grows by whole weeks. */
export const ACT_MIN_DAYS = 7;
/**
 * …and at least half the days of each span (D146): a span where most days are left out — the
 * start of a heating season, a long gap — compares a handful of days to a month, and on the demo
 * read « +40 % » where nothing had been done.
 */
export const minSideDays = (n: number) => Math.max(ACT_MIN_DAYS, n / 2);
/** …up to this many days after the action: later, something else has changed too. */
export const ACT_MAX_DAYS = 28;
/** The noise is read on the year before the action… */
export const NOISE_SPAN_DAYS = 365;
/** …and needs this many past comparisons to be a threshold; under it, no effect is called real. */
export const NOISE_MIN_SAMPLES = 8;

/** One day a side can count: its value (kWh or €) and what it is divided by (degree days, or 1). */
export interface DayPoint {
  value: number;
  weight: number;
}

export interface SideSum {
  from: string;
  to: string;
  /** The days counted, and those of the span left out (no reading, no temperature, not judged, too mild). */
  days: number;
  missing: number;
  value: number;
  weight: number;
}

/**
 * The days two spans can count, and the rooms left out of both (their id → the day of their first
 * reading, or null: unmeasuredReasons). Asked again for every pair of spans: the rooms measured on
 * both sides are not the same around every date.
 */
export type Series = (before: [string, string], after: [string, string]) => { days: Map<string, DayPoint>; leftOut: Map<string, string | null> };

/** The change after vs before, in %, or null when it cannot be said (too mild, nothing before). */
export type Change = (after: SideSum, before: SideSum) => number | null;

export type NoResult = 'avant-trop-court' | 'jours-manquants' | 'incomparable';

export interface Measured {
  state: 'mesure';
  /** Days of each span (a multiple of 7). */
  n: number;
  before: SideSum;
  after: SideSum;
  /** After vs before, in %: < 0 is a saving. */
  pct: number;
  /** The same in the unit of the values, over the days counted after: < 0 is a saving. */
  delta: number;
  /** The largest gap of the past comparisons, in % (absolute); null: too little past to say. */
  noise: number | null;
  samples: number;
  /** The change is beyond the noise: only then is it an effect. */
  clear: boolean;
  leftOut: Map<string, string | null>;
}

export type Outcome = { state: 'attente'; on: string } | { state: 'impossible'; why: NoResult } | Measured;

function sideSum(days: Map<string, DayPoint>, from: string, to: string): SideSum {
  const s: SideSum = { from, to, days: 0, missing: 0, value: 0, weight: 0 };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const p = days.get(d);
    if (!p) {
      s.missing++;
      continue;
    }
    s.days++;
    s.value += p.value;
    s.weight += p.weight;
  }
  return s;
}

const span = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
const weeks = (days: number) => Math.floor(days / 7) * 7;

interface Compared {
  before: SideSum;
  after: SideSum;
  /** Both spans count enough days (minSideDays). */
  enough: boolean;
  pct: number | null;
  leftOut: Map<string, string | null>;
}

/** The `n` days from `day` against the `n` before it; null when the data do not hold both spans. */
function compare(day: string, n: number, first: string, last: string, source: Series, change: Change): Compared | null {
  const w = markerWindow(day, first, last, n);
  if (span(...w.before) < n || span(...w.after) < n) return null;
  const { days, leftOut } = source(w.before, w.after);
  const before = sideSum(days, ...w.before);
  const after = sideSum(days, ...w.after);
  const enough = before.days >= minSideDays(n) && after.days >= minSideDays(n);
  return { before, after, enough, pct: enough ? change(after, before) : null, leftOut };
}

/**
 * What the home's own past says two neighbouring spans of `n` days differ by when nothing was
 * done: the same comparison, week after week over the year before `day` (never reaching it), and
 * the LARGEST gap found (D147). Null under NOISE_MIN_SAMPLES comparisons. The largest, not a
 * quantile: on the demo, where nothing was ever done, 15 dates in 87 passed « 9 in 10 », 7 pass the
 * largest. An effect smaller than what the home already did on its own is not called one.
 */
export function noiseOf(day: string, n: number, first: string, last: string, source: Series, change: Change): { noise: number | null; samples: number } {
  const gaps: number[] = [];
  const oldest = addDays(day, -NOISE_SPAN_DAYS);
  for (let m = addDays(day, -weeks(n + 6)); m >= oldest; m = addDays(m, -7)) {
    const c = compare(m, n, first, last, source, change);
    if (c?.pct !== null && c?.pct !== undefined) gaps.push(Math.abs(c.pct));
  }
  if (gaps.length < NOISE_MIN_SAMPLES) return { noise: null, samples: gaps.length };
  return { noise: Math.max(...gaps), samples: gaps.length };
}

/**
 * The measured effect of an action of `day`, the data running from `first` to `last`.
 * - under 7 days after: « attente », with the day the first result comes (the night after the 7th);
 * - the window grows by whole weeks up to 28 days; a week that cannot be read yet (days missing or
 *   too mild) waits for the next one, and says why once the 28 days are over;
 * - a change is `clear` only beyond the noise of the home's own past.
 */
export function measureAct(day: string, first: string, last: string, source: Series, change: Change): Outcome {
  const elapsed = last < day ? 0 : span(day, last);
  const next = (): Outcome => ({ state: 'attente', on: addDays(day, weeks(elapsed) + 7) });
  if (elapsed < ACT_MIN_DAYS) return next();
  const growing = elapsed < ACT_MAX_DAYS;
  const before = day <= first ? 0 : span(first, addDays(day, -1));
  if (before < ACT_MIN_DAYS) return { state: 'impossible', why: 'avant-trop-court' };
  const n = Math.min(ACT_MAX_DAYS, weeks(elapsed), weeks(before));
  const c = compare(day, n, first, last, source, change)!;
  if (!c.enough) return growing ? next() : { state: 'impossible', why: 'jours-manquants' };
  if (c.pct === null) return growing ? next() : { state: 'impossible', why: 'incomparable' };
  const { noise, samples } = noiseOf(day, n, first, last, source, change);
  // #1119: what the days after would have counted at the rate of before, asked of `change` itself
  // with a value of 1: at −100 % the value counted after is 0 and cannot be divided back from
  const unit = change({ ...c.after, value: 1 }, c.before);
  const expected = unit === null ? 0 : 1 / (1 + unit / 100);
  return {
    state: 'mesure',
    n,
    before: c.before,
    after: c.after,
    pct: c.pct,
    delta: c.after.value - expected,
    noise,
    samples,
    clear: noise !== null && Math.abs(c.pct) > noise,
    leftOut: c.leftOut,
  };
}

/**
 * D146, heating « à climat égal » over a few weeks: the kWh counted against what the home's
 * signature expects of the same days at their outdoor temperature (expectedKwh, the rule of the
 * forecast and of the unusual days), after vs before. The kWh per degree day of the other screens
 * (base 18 °C) compare a winter with a winter; between two neighbouring months of different cold
 * they move on their own (the home stops heating well under 18 °C): on the demo, two periods
 * without any action differed by ±13 % that way, ±7 % this way.
 */
export const signatureChange: Change = (after, before) => ratioChange(after.weight > 0 ? after.value / after.weight : null, before.weight > 0 ? before.value / before.weight : null);

/**
 * The signature an action is measured with: fitted on the days BEFORE it only (the season under
 * way once it has enough heating days, else the one before: forecastFit), so that what the action
 * changed is not already in what is expected. Null: the home has no signature yet.
 */
export function actFit(records: DayRecord[], weather: Weather, exclude: Set<string>, day: string): Fit | null {
  return forecastFit(records.filter((r) => r.day < day), weather, exclude, addDays(day, -1))?.fit ?? null;
}

/**
 * What a day weighs: what the signature expects of it. A day at HEATING_DAY_BELOW or milder is
 * outside what the signature was fitted on (fitSeason): it is not counted.
 */
export const signatureWeight =
  (fit: Fit) =>
  (w: [number, number, number]): number | null =>
    w[2] < HEATING_DAY_BELOW ? expectedKwh(fit, w[2]) : null;

/** Hot water: the value per day counted. */
export const perDayChange: Change = (after, before) => ratioChange(after.days ? after.value / after.days : null, before.days ? before.value / before.days : null);

/**
 * The heating days of the home for a before / after: a day counts when it has an outdoor
 * temperature (onWeather) and a weight (`weightOf`: null leaves the day out), is judged (`exclude`: lost, estimated, cut) and EVERY room of the
 * comparison has a reading — a room out of reach for a day would pass for a saving. The rooms
 * measured on one side only are left out of both and named (unmeasuredReasons; `stopped`: those
 * switched off on purpose stay, their fall is real). Counted on the raw rooms, the bedrooms of « Chambres » too (#1182).
 */
export function heatingSeries(records: DayRecord[], weather: Weather, exclude: Set<string>, stopped: Set<string>, weightOf: (w: [number, number, number]) => number | null): Series {
  const heat = rawRecords(records).filter((r) => r.cat === 'heating');
  const byDay = new Map<string, Map<string, number>>();
  for (const r of onWeather(heat, weather)) {
    if (exclude.has(r.day)) continue;
    const m = byDay.get(r.day) ?? byDay.set(r.day, new Map()).get(r.day)!;
    m.set(r.room, (m.get(r.room) ?? 0) + r.kwh);
  }
  return (before, after) => {
    const leftOut = unmeasuredReasons(heat, after[0], after[1], before[0], before[1], stopped);
    const rooms = new Set<string>();
    for (const r of heat) if (r.day >= before[0] && r.day <= after[1] && !leftOut.has(r.room) && !stopped.has(r.room)) rooms.add(r.room);
    const days = new Map<string, DayPoint>();
    for (let d = before[0]; d <= after[1]; d = addDays(d, 1)) {
      const m = byDay.get(d);
      if (!m || !rooms.size) continue;
      let value = 0;
      let whole = true;
      for (const room of rooms) {
        const k = m.get(room);
        if (k === undefined) whole = false;
        else value += k;
      }
      // a room switched off on purpose counts what it still reads, and nothing once it reads no more
      for (const room of stopped) if (!leftOut.has(room)) value += m.get(room) ?? 0;
      const weight = whole ? weightOf(weather.get(d)!) : null;
      if (weight !== null) days.set(d, { value, weight });
    }
    return { days, leftOut };
  };
}

/**
 * The water heater's euros of each day, all at ONE price (that of the day of the action): with the
 * price of each day, a rise of the tariff inside the window passed for an effect of the action.
 * What moved to the off-peak hours still counts. Without a price: its kWh.
 */
export function waterPerDay(records: DayRecord[], tariffs: TariffMap, price: TrveRow | null, off: 1 | 2, shares: { perRoom: Map<string, number>; overall: number }): Map<string, number> {
  const byDay = new Map<string, DayRecord[]>();
  for (const r of records) (byDay.get(r.day) ?? byDay.set(r.day, []).get(r.day)!).push(r);
  return new Map([...byDay].map(([day, rs]) => [day, price ? energyCostTrve(rs, tariffs, () => price, 0, off, shares).energy : rs.reduce((s, r) => s + r.kwh, 0)]));
}

/** A value per day as it is (the water heater's cost, or its kWh): a day without one is missing. */
export const dailySeries =
  (perDay: Map<string, number>, exclude: Set<string> = new Set()): Series =>
  (before, after) => {
    const days = new Map<string, DayPoint>();
    for (let d = before[0]; d <= after[1]; d = addDays(d, 1)) if (perDay.has(d) && !exclude.has(d)) days.set(d, { value: perDay.get(d)!, weight: 1 });
    return { days, leftOut: new Map() };
  };

// ------------------------------------------------------------------ the line of the Accueil

/**
 * The one action the Accueil may speak of: a result not seen yet (the most recent action first),
 * else the result that comes soonest; null when there is nothing new nor awaited.
 */
export function homeAct<T extends { act: Act; outcome: Outcome | null }>(all: readonly T[]): T | null {
  const fresh = all.filter((x) => x.outcome?.state === 'mesure' && !x.act.seen).sort((a, b) => (a.act.day < b.act.day ? 1 : -1));
  if (fresh.length) return fresh[0];
  const waiting = all.filter((x) => x.outcome?.state === 'attente').sort((a, b) => ((a.outcome as { on: string }).on < (b.outcome as { on: string }).on ? -1 : 1));
  return waiting[0] ?? null;
}

// ------------------------------------------------------------------ from « Où sont les économies ? »

let pending: ActKind | null = null;
/** « C'est fait » on a gain: the kind the form of « Mes gestes » opens on, once. */
export const pendingKind = {
  set: (k: string | undefined) => void (pending = k && Object.hasOwn(ACT_KINDS, k) ? (k as ActKind) : null),
  take: (): ActKind | null => {
    const k = pending;
    pending = null;
    return k;
  },
};
