// #383 / #400: the figures of « où en suis-je ? », computed once for every screen that says them
// (the Accueil verdict and month tile, the vue Proche): one scope — the rooms out of reach over
// the period or a year earlier (#346) are left out of EVERY figure (spent, expected, gap, %,
// year-over-year) and named — so that two screens never give two numbers for one question.
import { type DayRecord, addDays, minusYears, pctChange, total } from '../aggregate';
import { type Verdict, comparedToExpected, daysRead, tooFewDays } from '../analysis';
import { plural } from '../glossary';
import { daysBetween } from '../periods';
import { ds } from '../app';
import { type MoneyVerdict, heatVerdict, missedKwh } from '../home';
import { costAvailable, costOf, fmtEur, fmtKwh } from '../ui';
import { WOOD_ROOM, woodIn } from '../wood';
import { lostDaysIn, lostText, pairedRecords } from '../room-offline';
import { comparableRecords, offlineInfo, referenceLeftOut } from './offline-rooms';

export interface Money {
  value: number;
  unit: '€' | 'kWh';
  kwh: number;
}

/** Euros when prices are known, else kWh (every amount of the Accueil). */
export function money(records: DayRecord[], from: string, to: string): Money {
  const kwh = total(records, from, to);
  const eur = costAvailable() ? costOf(records, from, to) : null;
  return eur === null ? { value: kwh, unit: 'kWh', kwh } : { value: eur, unit: '€', kwh };
}
export const fmtMoney = (v: number, unit: '€' | 'kWh') => (unit === '€' ? fmtEur(v) : fmtKwh(v));

/**
 * Change vs the same days a year earlier, in euros when both are priced, else in kWh. #749: with
 * `wood` (verdictWood), the stove's wood of each side is added, as the verdict and the month
 * amount count it (homeScope; withWood: from the first day of electricity on), so that the % is
 * the change of the amount written beside it.
 */
/** The electricity of [from, to], plus the stove's wood when it counts (never before the archive starts). */
export function spentIn(records: DayRecord[], from: string, to: string, wood: Map<string, [number, number]> | null, first = ''): Money {
  const m = money(records, from, to);
  if (!wood) return m;
  const w = woodIn(wood, from < first ? first : from, to);
  return { value: m.value + (m.unit === '€' ? w.eur : w.kwh), unit: m.unit, kwh: m.kwh + w.kwh };
}

export function yoy(all: DayRecord[], from: string, to: string, wood: Map<string, [number, number]> | null = null): number | null {
  if (!all.some((r) => r.day <= minusYears(to))) return null;
  // #346: a room no longer measured is not « en baisse »; #1000: a day lost on one side leaves the other
  const records = pairedRecords(comparableRecords(all, from, to).records, from, to, offlineInfo().lost);
  // too few days read in both years: no % beside « Trop peu de jours relevés »
  if (offlineInfo().lost.size) {
    const paired = new Set(records.filter((r) => r.room !== WOOD_ROOM).map((r) => r.day));
    const total = daysBetween(from, to);
    let read = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) if (paired.has(d) || paired.has(minusYears(d))) read++;
    if (tooFewDays(read, total)) return null;
  }
  const first = all.reduce((a, r) => (!a || r.day < a ? r.day : a), '');
  const side = (f: string, t: string) => spentIn(records, f, t, wood, first);
  const now = side(from, to);
  const before = side(minusYears(from), minusYears(to));
  return now.unit === before.unit ? pctChange(now.value, before.value) : pctChange(now.kwh, before.kwh);
}

/** The change of one room (its own records) on the days read in both years: ten days nobody was read are no fall of 33 %. */
export function roomChange(mine: DayRecord[], from: string, to: string): number | null {
  const pair = pairedRecords(mine, from, to, offlineInfo().lost);
  const [now, before] = [money(pair, from, to), money(pair, minusYears(from), minusYears(to))];
  return before.kwh > 0 ? (now.unit === before.unit && before.value > 0 ? pctChange(now.value, before.value) : pctChange(now.kwh, before.kwh)) : null;
}

export interface Scope {
  /** The records counted: without the rooms left out (#433: with the wood as day records when it counts). */
  records: DayRecord[];
  /** Names of the rooms left out (offline over the period or a year earlier). */
  left: string[];
  /** Spent over the period, on that scope (#433: electricity + wood when the wood counts). */
  spent: Money;
  /** The electricity alone over the period, on that scope. */
  elec: Money;
  /** #433: the stove's wood is counted in `spent` and in the verdict. */
  wood: boolean;
  /** The verdict against the previous years (null: no previous year yet). */
  v: Verdict | null;
  /** The same, priced: what the screens write. */
  m: MoneyVerdict | null;
  /** #570: the rooms not measured on both sides of a reference (left out of every figure), named. */
  unmeasured: { names: string[]; phrase: string };
  /** #1001: « 14 jours sans relevé : l’attendu ne compte que les jours relevés », or ''. */
  lost: string;
  /** « 1 jour relevé sur 26 » when too little was read to compare (then no verdict), or ''. */
  few: string;
  /** kWh the days without a reading used, for the projections (missedKwh). */
  missed: number;
}

/**
 * The verdict of [from, to] as the Accueil says it, on its one scope; #433: with the stove's wood
 * of each day (`wood`, verdictWood) counted as heating, this year and in the reference years.
 */
export function homeScope(all: DayRecord[], from: string, to: string, wood: Map<string, [number, number]> | null = null): Scope {
  const off = comparableRecords(all, from, to);
  // #570: a room without readings on one side of a reference year (the water heater missing all
  // year, a radiator added since) is left out of both sides and named, never the reference year
  const both = referenceLeftOut(off.records, from, to);
  const cmp = { records: both.records, left: off.left };
  const elec = money(cmp.records, from, to);
  const h = heatVerdict(cmp.records, from, to, ds!.weather, elec.unit === '€' ? elec.value : null, wood, offlineInfo().lost);
  const w = h.wood;
  const seen = daysRead(cmp.records, from, to, offlineInfo().lost);
  const few = !h.v && seen.few ? `${plural(seen.read, 'jour relevé', 'jours relevés')} sur ${seen.total}` : '';
  // too few days for a verdict, not for what the others used: a projection without them fell by two thirds
  const missed = seen.few ? (comparedToExpected(h.records, from, to, ds!.weather, undefined, offlineInfo().lost)?.missing ?? 0) : missedKwh(h.v);
  const spent = w ? { value: elec.value + (elec.unit === '€' ? w.eur : w.kwh), unit: elec.unit, kwh: elec.kwh + w.kwh } : elec;
  return { records: h.records, left: cmp.left, spent, elec, wood: !!w, v: h.v, m: h.m, unmeasured: { names: both.names, phrase: both.phrase }, lost: h.v ? lostText(lostDaysIn(cmp.records, offlineInfo().lost, from, to).size) : '', few, missed };
}
