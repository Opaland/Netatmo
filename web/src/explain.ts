// #337: « Expliquer un mois » — why did a month cost more (or less) than the same month a year
// earlier? The change is split into parts that add up exactly to it:
//   météo        the heating of last year scaled by the degree days (the cold really observed);
//   consignes    the temperature asked of the radiators (≈ 7 % of heating per °C, ADEME rule);
//   pièces       what each room measured beyond weather and setpoints (room by room);
//   hors ligne   the rooms without reading (#346): their share estimated from the meter;
//   mode         a change of heating: a radiator switched off on purpose (a stove in the living
//                room…, ⚙ Mon logement): its whole change, never « vos réglages »;
//   eau chaude   the water heater;
//   autres usages the meter minus heating and hot water (cooking, lights, appliances).
// With the Linky meter the total is the whole home; without it, radiators and water heater only.
// Pure functions, no DOM (explain.test.ts).
import { type DayRecord, WOOD_ROOM, addDays, minusYears, pairOf, pctChange, rawRecords } from './aggregate';
import { type LostDays, type Weather, dju, tooFewDays } from './analysis';
import { daysBetween } from './periods';
import { ADEME_PER_DEGREE } from './checks';
import { MONTHS_LONG, andList, monthLong, signedPct } from './glossary';
import type { CutKind } from './incidents';
import { woodIn } from './wood';
import { type OfflineEstimate, type OfflineRun, type StoppedRoom, offlineDaysIn, offlineText, unmeasuredPhrase, unmeasuredReasons, unreadDays } from './room-offline';

export type StepKey = 'meteo' | 'consignes' | 'mode' | 'pieces' | 'horsligne' | 'eau' | 'autres';
export const STEP_LABEL: Record<StepKey, string> = {
  meteo: 'Météo',
  consignes: 'Températures demandées',
  mode: 'Changement de mode de chauffage',
  pieces: 'Pièces',
  horsligne: 'Pièces hors ligne',
  eau: 'Eau chaude',
  autres: 'Autres usages',
};

export interface Step {
  key: StepKey;
  label: string;
  /** kWh added (> 0) or saved (< 0) vs the same month a year earlier. */
  kwh: number;
  /** Partly estimated (rooms offline). */
  estimated?: boolean;
}

export interface RoomPart {
  id: string;
  name: string;
  /** kWh this month (measured, plus the estimate of the offline days). */
  now: number;
  ref: number;
  /** Change once weather and setpoints are taken out. */
  rest: number;
  setpoint: number;
  offline: boolean;
  /** The run that makes it `offline` (the latest that touches one of the two months). */
  run?: OfflineRun;
  /** Switched off on purpose (a stove…): its change is a change of heating. */
  stopped?: StoppedRoom;
  /** kWh estimated from the meter this month (offline days), and in the same month a year earlier. */
  estimated: number;
  estimatedRef: number;
}

export interface Explanation {
  month: string;
  from: string;
  to: string;
  refFrom: string;
  refTo: string;
  /** The month is still running (compared on the same days). */
  partial: boolean;
  /** Whole home (Linky) or radiators and water heater only. */
  basis: 'linky' | 'intuis';
  now: number;
  ref: number;
  delta: number;
  pct: number;
  steps: Step[];
  rooms: RoomPart[];
  weather: { now: number; ref: number } | null;
  setpoint: { now: number; ref: number } | null;
  other: { now: number; ref: number } | null;
  water: { now: number; ref: number };
  /** `before`: out of reach a year earlier only (`estimated` is then the estimate of that month). #570: `until` the run's last day; `unmeasured`: no reading in one of the two months, counted in « autres usages ». */
  offline: { id: string; name: string; since: string; until: string; ongoing: boolean; cut?: boolean; before?: boolean; estimated: number | null; unmeasured: boolean }[];
  /** #570: the rooms without readings on one side (unmeasuredPhrase, « hors … »): counted in « autres usages » with the meter, else left out. */
  unmeasured: string;
  /** Rooms switched off on purpose over the month or a year earlier. */
  stopped: { id: string; name: string; text: string; stop: StoppedRoom }[];
  /** #394: days of the month left out with their day a year earlier (a cut on either), and the cause. */
  /** `lost` (#1001): a day no device was read, on one side at least. */
  cuts: { day: string; ref: string; kind: CutKind | 'lost'; on: 'now' | 'ref' }[];
}

export interface ExplainInput {
  month: string; // YYYY-MM
  last: string; // last day of the data
  records: DayRecord[];
  rooms: { id: string; name: string; category: string }[];
  weather: Weather | null;
  linky: Map<string, number>;
  temps: Map<string, Map<string, [number, number | null]>>;
  runs: OfflineRun[];
  estimate: OfflineEstimate;
  /** #394: days touched by a power or Internet cut (incidents.ts). */
  cuts?: Map<string, CutKind>;
  /** The days without a reading of each raw room (lostRoomDays). */
  lost?: LostDays;
  /** #570: the rooms switched off on purpose (stoppedIds, raw ids): they stay in the comparison. */
  stopped?: Set<string>;
  /** #1183: household view: raw room → room shown, and the names (roomNameShown). All the rest is raw: explained on the rooms, grouped here. */
  shown?: { roomMap?: Map<string, string>; nameOf: (id: string) => string };
}

const monthEnd = (ym: string) => addDays(`${nextMonth(ym)}-01`, -1);
function nextMonth(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;

/** Months that can be explained: with data, and data on the same days a year earlier (newest first). */
export function explainableMonths(records: DayRecord[], last: string): string[] {
  const months = new Set<string>();
  for (const r of records) if (r.day <= last) months.add(r.day.slice(0, 7));
  return [...months].filter((m) => months.has(`${Number(m.slice(0, 4)) - 1}${m.slice(4)}`)).sort().reverse();
}

/** Mean setpoint of a room over [from, to] (days with one, `skip` left out), or null. */
function meanSetpoint(t: Map<string, [number, number | null]> | undefined, from: string, to: string, skip: Set<string>): { mean: number; days: number } | null {
  if (!t) return null;
  let s = 0;
  let n = 0;
  for (const [d, v] of t) if (d >= from && d <= to && v[1] !== null && !skip.has(d)) (s += v[1]), n++;
  return n ? { mean: s / n, days: n } : null;
}

/** Linky covers every day of [from, to] (`skip` left out). */
function linkySum(linky: Map<string, number>, from: string, to: string, skip: Set<string>): number | null {
  let s = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (skip.has(d)) continue;
    const v = linky.get(d);
    if (v === undefined) return null;
    s += v;
  }
  return s;
}

/**
 * #394, #423: the days left out of both periods (each day of cut and its day a year earlier). One
 * set for the electricity here and for the stove's wood on the screen, so that both are counted on
 * the same days.
 */
export function skippedDays(e: Pick<Explanation, 'cuts'>): Set<string> {
  return new Set(e.cuts.flatMap((c) => [c.day, c.ref]));
}

/** #423: the stove's wood (kWh, €) of both periods, on the days the electricity is counted. */
export function explainWood(daily: Map<string, [number, number]>, e: Pick<Explanation, 'from' | 'to' | 'refFrom' | 'refTo' | 'cuts'>) {
  const skip = skippedDays(e);
  return { now: woodIn(daily, e.from, e.to, skip), ref: woodIn(daily, e.refFrom, e.refTo, skip) };
}

/** « hors ligne depuis le … », « arrêté depuis le … (poêle) » : what sets a room apart from the others of its group, or ''. */
const stateOf = (r: Pick<RoomPart, 'run' | 'stopped'>) => (r.stopped ? JSON.stringify([r.stopped.from, r.stopped.reason, r.stopped.label]) : r.run ? offlineText(r.run) : '');

/**
 * #1183: the rooms explained one by one, one line per group shown and per state (measured, out of reach,
 * switched off): one bedroom stopped does not take the rise of the others with it. Each line of a group
 * told apart is « Chambres (en partie) », no bedroom is named. `members`: the raw rooms of the comparison.
 */
function groupShown<T extends { id: string; name: string }>(xs: T[], members: Iterable<string>, shown: ExplainInput['shown'], state: (x: T) => string, add: (a: T, b: T) => T): T[] {
  const map = shown?.roomMap;
  if (!shown || !map?.size) return xs;
  const size = new Map<string, number>();
  for (const id of new Set(members)) size.set(map.get(id) ?? id, (size.get(map.get(id) ?? id) ?? 0) + 1);
  const out = new Map<string, { x: T; n: number }>();
  for (const x of xs) {
    const id = map.get(x.id);
    const key = id ? `${id}|${state(x)}` : x.id;
    const had = out.get(key);
    out.set(key, had ? { x: add(had.x, x), n: had.n + 1 } : { x, n: 1 });
  }
  return [...out.values()].map(({ x, n }) => {
    const id = map.get(x.id);
    return id ? { ...x, id, name: shown.nameOf(n === size.get(id) ? id : x.id) } : x;
  });
}

/** The explanation of a month vs the same days a year earlier; null without a reference. */
export function explainMonth(i: ExplainInput): Explanation | null {
  const from = `${i.month}-01`;
  const end = monthEnd(i.month);
  const to = end < i.last ? end : i.last;
  if (to < from) return null;
  const refFrom = minusYears(from);
  const refTo = minusYears(to);
  // #394: a day touched by a cut, this year or a year earlier, is left out of both periods
  const cuts: Explanation['cuts'] = [];
  const unread = new Set([...unreadDays(i.records, from, to), ...unreadDays(i.records, refFrom, refTo)]);
  // a single day a room lost is no run (OFFLINE_MIN_DAYS): it is neither estimated nor said « hors ligne »,
  // it leaves both months for everybody rather than count 0
  const single = (d: string) => !unread.has(d) && ((d >= from && d <= to) || (d >= refFrom && d <= refTo));
  const read = new Set(rawRecords(i.records.filter((r) => (r.day >= from && r.day <= to) || (r.day >= refFrom && r.day <= refTo))).map((r) => r.room));
  // #871 L20: two days in a row are a run among the days somebody was read (offlineRuns): a day nobody was
  // read is stepped over, or the day a room lost next to a general cut would count 0 for that room
  const anyRead = new Set(rawRecords(i.records).filter((r) => r.room !== WOOD_ROOM).map((r) => r.day));
  const inRun = (lost: Set<string>, d: string, step: 1 | -1) => {
    let n = addDays(d, step);
    while (n <= i.last && lost.has(n) && !anyRead.has(n)) n = addDays(n, step);
    return lost.has(n);
  };
  for (const [room, lost] of i.lost ?? []) if (read.has(room)) for (const d of lost) if (single(d) && !inRun(lost, d, -1) && !inRun(lost, d, 1)) unread.add(d);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ref = pairOf(d) ?? d; // a 29 February goes alone
    const kind = i.cuts?.get(d) ?? i.cuts?.get(ref);
    if (kind) cuts.push({ day: d, ref, kind, on: i.cuts?.has(d) ? 'now' : 'ref' });
    else if (unread.has(d) || unread.has(ref)) cuts.push({ day: d, ref, kind: 'lost', on: unread.has(d) ? 'now' : 'ref' });
  }
  // #998: a few days left say nothing of a month
  const total = daysBetween(from, to);
  if (cuts.some((c) => c.kind === 'lost') && tooFewDays(total - cuts.length, total)) return null;
  const skip = skippedDays({ cuts });
  const sum = (room: string, f: string, t: string) => i.records.reduce((s, r) => s + (r.room === room && r.day >= f && r.day <= t && !skip.has(r.day) ? r.kwh : 0), 0);
  const estimatedIn = (est: OfflineEstimate, room: string, f: string, t: string): number | null => {
    const days = est.days.get(room);
    if (!days) return null;
    let s = 0;
    let n = 0;
    for (const [d, v] of days) if (d >= f && d <= t && !skip.has(d)) (s += v), n++;
    return n ? s : null;
  };
  const djuBetween = (w: Weather, f: string, t: string) => {
    let s = 0;
    let n = 0;
    for (let d = f; d <= t; d = addDays(d, 1)) {
      const v = w.get(d);
      if (v && !skip.has(d)) (s += dju(v)), n++;
    }
    return { dju: s, days: n };
  };
  const refAny = i.records.some((r) => r.day >= refFrom && r.day <= refTo);
  if (!refAny) return null;
  // #570: a room (water heater included) without any reading in one of the two months is no part of
  // the change: with the meter it is counted in « autres usages » on both sides, without the meter
  // it is left out of both; never « +135 kWh d'eau chaude » for a water heater not measured then
  // a run counts when it touches one of the two months (not the year between them)
  const touches = (x: OfflineRun) => (x.to >= from && x.from <= to) || (x.to >= refFrom && x.from <= refTo);
  // a heated room offline keeps its estimate from the meter (#346): only the water heater and a
  // radiator added since (no run: it was not there yet) are taken out
  const waterIds = new Set(i.rooms.filter((r) => r.category === 'water_heater').map((r) => r.id));
  const unmeasured = new Map(
    [...unmeasuredReasons(i.records, from, to, refFrom, refTo, i.stopped)].filter(([id]) => waterIds.has(id) || !i.runs.some((x) => !x.stopped && x.room === id && touches(x))),
  );
  const followed = i.rooms.filter((r) => r.category !== 'ignore' && !unmeasured.has(r.id));
  const heat = followed.filter((r) => r.category === 'heating');
  const waterRooms = followed.filter((r) => r.category === 'water_heater');
  // weather: the degree days of both periods, when every day is known
  const wNow = i.weather ? djuBetween(i.weather, from, to) : null;
  const wRef = i.weather ? djuBetween(i.weather, refFrom, refTo) : null;
  const days = dayCount(from, to) - cuts.length;
  // the reference of a leap February has 28 days (minusYears): each period is complete on its own
  // days, the days of cut left out of both
  let refDays = 0;
  for (let d = refFrom; d <= refTo; d = addDays(d, 1)) if (!skip.has(d)) refDays++;
  const weather = wNow && wRef && wNow.days === days && wRef.days === refDays && wRef.dju > 5 ? { now: wNow.dju, ref: wRef.dju } : null;
  const wf = weather ? weather.now / weather.ref : 1;
  // rooms: measured + estimated (offline days)
  const rooms: RoomPart[] = [];
  let spNow = 0, spRef = 0, spW = 0;
  const runOf = (room: string) => i.runs.filter((x) => !x.stopped && x.room === room && touches(x)).pop();
  for (const r of heat) {
    const estNow = estimatedIn(i.estimate, r.id, from, to) ?? 0;
    const estRef = estimatedIn(i.estimate, r.id, refFrom, refTo) ?? 0;
    const now = sum(r.id, from, to) + estNow;
    const ref = sum(r.id, refFrom, refTo) + estRef;
    const live = i.runs.filter((x) => !x.stopped);
    const offline = offlineDaysIn(live, r.id, from, to) > 0 || offlineDaysIn(live, r.id, refFrom, refTo) > 0;
    const stopped = i.runs.find((x) => x.stopped && x.room === r.id && x.to >= refFrom && x.from <= to)?.stopped;
    if (stopped) {
      // a change of heating: all of it, not the weather nor the setpoints
      if (now || ref) rooms.push({ id: r.id, name: r.name, now, ref, rest: now - ref, setpoint: 0, offline: false, stopped, estimated: 0, estimatedRef: 0 });
      continue;
    }
    const expected = ref * wf;
    let setpoint = 0;
    if (!offline) {
      const a = meanSetpoint(i.temps.get(r.id), from, to, skip);
      const b = meanSetpoint(i.temps.get(r.id), refFrom, refTo, skip);
      if (a && b && a.days >= days / 2 && b.days >= days / 2) {
        setpoint = expected * ADEME_PER_DEGREE * (a.mean - b.mean);
        spNow += a.mean * ref;
        spRef += b.mean * ref;
        spW += ref;
      }
    }
    if (!now && !ref) continue;
    rooms.push({ id: r.id, name: r.name, now, ref, rest: now - expected - setpoint, setpoint, offline, ...(offline ? { run: runOf(r.id) } : {}), estimated: estNow, estimatedRef: estRef });
  }
  const H = (k: 'now' | 'ref') => rooms.reduce((s, r) => s + r[k], 0);
  const water = {
    now: waterRooms.reduce((s, r) => s + sum(r.id, from, to) + (estimatedIn(i.estimate, r.id, from, to) ?? 0), 0),
    ref: waterRooms.reduce((s, r) => s + sum(r.id, refFrom, refTo) + (estimatedIn(i.estimate, r.id, refFrom, refTo) ?? 0), 0),
  };
  const lNow = linkySum(i.linky, from, to, skip);
  const lRef = linkySum(i.linky, refFrom, refTo, skip);
  const basis = lNow !== null && lRef !== null ? 'linky' : 'intuis';
  const now = basis === 'linky' ? lNow! : H('now') + water.now;
  const ref = basis === 'linky' ? lRef! : H('ref') + water.ref;
  const pct = pctChange(now, ref); // #677: null exactly when ref <= 0, as before
  if (pct === null) return null;
  const other = basis === 'linky' ? { now: now - H('now') - water.now, ref: ref - H('ref') - water.ref } : null;
  const meteo = rooms.filter((r) => !r.stopped).reduce((s, r) => s + r.ref * (wf - 1), 0);
  const offRooms = rooms.filter((r) => r.offline);
  const offline = i.rooms
    .filter((r) => r.category !== 'ignore')
    .flatMap((r) => {
      const run = runOf(r.id);
      if (!run) return [];
      const out = unmeasured.has(r.id);
      const before = run.to < from; // read all this month: the hole is a year earlier
      const estimated = out ? null : before ? estimatedIn(i.estimate, r.id, refFrom, refTo) : estimatedIn(i.estimate, r.id, from, to);
      return [{ id: r.id, name: r.name, since: run.from, until: run.to, ongoing: run.ongoing, ...(run.cut ? { cut: true } : {}), ...(before ? { before } : {}), estimated, unmeasured: out }];
    });
  const members = [...rooms, ...offline].map((r) => r.id).concat([...unmeasured.keys()]);
  const roomsShown = groupShown(rooms, members, i.shown, stateOf, (a, b) => ({
    ...a,
    now: a.now + b.now,
    ref: a.ref + b.ref,
    rest: a.rest + b.rest,
    setpoint: a.setpoint + b.setpoint,
    estimated: a.estimated + b.estimated,
    estimatedRef: a.estimatedRef + b.estimatedRef,
  }));
  const offlineShown = groupShown(
    offline,
    members,
    i.shown,
    (o) => JSON.stringify([o.since, o.until, o.ongoing, o.cut, o.unmeasured, o.estimated === null]),
    (a, b) => ({ ...a, estimated: a.estimated === null || b.estimated === null ? null : a.estimated + b.estimated }),
  );
  const changed = roomsShown.filter((r) => r.stopped);
  const steps: Step[] = [
    { key: 'meteo', label: STEP_LABEL.meteo, kwh: meteo },
    { key: 'consignes', label: STEP_LABEL.consignes, kwh: rooms.reduce((s, r) => s + r.setpoint, 0) },
    ...(changed.length ? [{ key: 'mode' as const, label: modeLabel(changed), kwh: changed.reduce((s, r) => s + r.rest, 0) }] : []),
    { key: 'pieces', label: STEP_LABEL.pieces, kwh: rooms.filter((r) => !r.offline && !r.stopped).reduce((s, r) => s + r.rest, 0) },
  ];
  const atPanel = new Set(i.runs.filter((x) => x.cut && touches(x)).map((x) => x.room));
  const allCut = offRooms.every((r) => atPanel.has(r.id)); // #1054
  if (offRooms.length) steps.push({ key: 'horsligne', label: allCut ? 'Pièces coupées au tableau' : STEP_LABEL.horsligne, kwh: offRooms.reduce((s, r) => s + r.rest, 0), estimated: offRooms.some((r) => r.estimated > 0 || r.estimatedRef > 0) });
  if (waterRooms.length) steps.push({ key: 'eau', label: STEP_LABEL.eau, kwh: water.now - water.ref });
  if (other) steps.push({ key: 'autres', label: STEP_LABEL.autres, kwh: other.now - other.ref });
  const name = new Map(i.rooms.map((r) => [r.id, r.name]));
  const unmeasuredText = unmeasuredPhrase(unmeasured, i.shown?.nameOf ?? ((id) => name.get(id) ?? id));
  return {
    month: i.month,
    from,
    to,
    refFrom,
    refTo,
    partial: to < end,
    basis,
    now,
    ref,
    delta: now - ref,
    pct,
    steps,
    rooms: roomsShown.sort((a, b) => Math.abs(b.rest) - Math.abs(a.rest)),
    weather,
    setpoint: spW ? { now: spNow / spW, ref: spRef / spW } : null,
    other,
    water,
    offline: offlineShown,
    unmeasured: unmeasuredText,
    stopped: changed.map((r) => ({ id: r.id, name: r.name, stop: r.stopped!, text: offlineText({ from: r.stopped!.from, to, ongoing: true, stopped: r.stopped }) })),
    cuts,
  };
}

/** « Changement de mode de chauffage (poêle : Salon) », « … (Bureau arrêté) ». */
function modeLabel(rooms: RoomPart[]): string {
  const named = (of: (reason: StoppedRoom['reason']) => boolean) => [...new Set(rooms.filter((r) => of(r.stopped!.reason)).map((r) => r.name))];
  const stove = named((x) => x === 'poele');
  const gone = named((x) => x === 'retires'); // #440
  const other = named((x) => x !== 'poele' && x !== 'retires');
  const parts = [stove.length ? `poêle : ${and(stove)}` : '', gone.length ? `radiateurs retirés : ${and(gone)}` : '', other.length ? `${and(other)} arrêté${other.length > 1 ? 's' : ''}` : ''].filter(Boolean);
  return `${STEP_LABEL.mode} (${parts.join(', ')})`;
}

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
/** « 112 kWh » (absolute value, rounded). */
export const kwhAbs = (v: number) => `${nf0.format(Math.round(Math.abs(v)))} kWh`;
/** « +112 kWh », « −35 kWh », « 0 kWh ». */
export const kwhSigned = (v: number) => {
  const r = Math.round(v);
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${nf0.format(Math.abs(r))} kWh`;
};

/** What a step means, in a few words (« plus froid », « hors ligne, estimée »). */
export function stepNote(e: Explanation, s: Step): string {
  switch (s.key) {
    case 'meteo':
      return e.weather ? `${e.weather.now > e.weather.ref ? 'plus froid' : e.weather.now < e.weather.ref ? 'plus doux' : 'aussi froid'} : ${nf0.format(e.weather.now)} degrés-jours contre ${nf0.format(e.weather.ref)}` : 'météo inconnue sur l’une des deux périodes';
    case 'consignes':
      return e.setpoint ? `${(e.setpoint.now >= e.setpoint.ref ? '+' : '−') + Math.abs(e.setpoint.now - e.setpoint.ref).toFixed(1).replace('.', ',')} °C demandés en moyenne` : 'températures demandées non relevées';
    case 'mode':
      return e.stopped.map((x) => `radiateur ${x.text}${x.stop.label ? ` : ${x.stop.label}` : ''}`).join(' ; ');
    case 'pieces':
      return 'à météo et températures demandées égales';
    case 'horsligne':
      return s.estimated ? 'estimée d’après le compteur Linky' : `${e.offline.every((o) => o.before) ? 'non mesurée un an plus tôt' : 'plus mesurée'}, sans compteur Linky pour l’estimer`;
    case 'eau':
      return 'chauffe-eau';
    default:
      // #570: a device without any reading in one of the two months is in this part, on both sides
      return `compteur − chauffage − eau chaude${e.unmeasured ? `, ${e.unmeasured.replace(/^hors /, 'dont ')}` : ''}`;
  }
}

/** Short noun of a step for the sentence (« le froid », « la Cuisine hors ligne »). */
function stepPhrase(e: Explanation, s: Step): string {
  switch (s.key) {
    case 'meteo':
      return s.kwh > 0 ? 'un mois plus froid' : 'un mois plus doux';
    case 'consignes':
      return s.kwh > 0 ? 'des températures demandées plus hautes' : 'des températures demandées plus basses';
    case 'mode': {
      const stove = e.stopped.filter((x) => x.stop.reason === 'poele').map((x) => x.name);
      if (stove.length === e.stopped.length) return `le poêle (${and(stove)})`;
      // #440: radiators taken down, the room heated otherwise: a change of heating, not a saving
      if (e.stopped.every((x) => x.stop.reason === 'retires')) return `le retrait des radiateurs (${and(e.stopped.map((x) => x.name))})`;
      return `l’arrêt des radiateurs (${and(e.stopped.map((x) => x.name))})`;
    }
    case 'pieces': {
      const top = e.rooms.filter((r) => !r.offline && !r.stopped && Math.sign(r.rest) === Math.sign(s.kwh)).slice(0, 2);
      return top.length ? `${s.kwh > 0 ? 'la hausse' : 'la baisse'} des pièces, surtout ${and(top.map((r) => r.name))}` : 'les pièces';
    }
    case 'horsligne': {
      // #1054: a room cut at the panel is not « hors ligne »
      const cut = e.offline.filter((o) => o.cut);
      const why = !cut.length ? 'hors ligne' : cut.length < e.offline.length ? 'hors ligne ou coupées au tableau' : cut.length > 1 ? 'coupées au tableau' : 'coupée au tableau';
      return `${and(e.offline.map((o) => o.name)) || 'les pièces'} ${why}`;
    }
    case 'eau':
      return 'l’eau chaude';
    default:
      return 'les autres usages';
  }
}

/** « a », « a et b », « a, b et c »; « Chambres (en partie) » on two lines (#1183) is said once. */
const and = (names: string[]) => andList([...new Set(names)]);

/** The sentence of the verdict, in plain words, from the biggest parts. */
export function explainSentence(e: Explanation, eurPerKwh: number | null = null): string {
  const m = MONTHS_LONG[Number(e.month.slice(5, 7)) - 1];
  const refLabel = monthLong(e.refFrom.slice(0, 7));
  const day = Number(e.to.slice(8, 10));
  const span = e.partial ? ` (${day === 1 ? 'le 1er' : `du 1er au ${day}`})` : '';
  const what = e.basis === 'linky' ? 'le logement a consommé' : 'radiateurs et chauffe-eau ont consommé';
  const eur = eurPerKwh ? `, ≈ ${nf0.format(Math.round(Math.abs(e.delta) * eurPerKwh))} €` : '';
  if (Math.abs(e.pct) < 3) return `En ${m} ${e.month.slice(0, 4)}${span}, ${what} à peu près autant qu’en ${refLabel} (${signedPct(e.pct)}).`;
  const up = e.delta > 0;
  const head = `En ${m} ${e.month.slice(0, 4)}${span}, ${what} ${kwhAbs(e.delta)} de ${up ? 'plus' : 'moins'} qu’en ${refLabel} (${signedPct(e.pct)}${eur}).`;
  const significant = e.steps.filter((s) => Math.abs(s.kwh) >= Math.max(5, Math.abs(e.delta) * 0.1));
  const pushing = significant.filter((s) => Math.sign(s.kwh) === Math.sign(e.delta)).sort((a, b) => Math.abs(b.kwh) - Math.abs(a.kwh));
  const against = significant.filter((s) => Math.sign(s.kwh) !== Math.sign(e.delta)).sort((a, b) => Math.abs(b.kwh) - Math.abs(a.kwh));
  const part = (s: Step) => `${stepPhrase(e, s)} (${kwhSigned(s.kwh)}${s.estimated ? ', estimé' : ''})`;
  const why = pushing.length ? ` Surtout ${and(pushing.slice(0, 3).map(part))}` : '';
  const but = against.length ? `${why ? ' ; en partie compensé par' : ' En sens inverse :'} ${and(against.slice(0, 2).map(part))}` : '';
  return `${head}${why}${but}${why || but ? '.' : ''}`;
}
