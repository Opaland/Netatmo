// #383 / #400: the figures of « où en suis-je ? », computed once for every screen that says them
// (the Accueil verdict and month tile, the vue Proche): one scope — the rooms out of reach over
// the period or a year earlier (#346) are left out of EVERY figure (spent, expected, gap, %,
// year-over-year) and named — so that two screens never give two numbers for one question.
import { type DayRecord, minusYears, pctChange, total } from '../aggregate';
import type { Verdict } from '../analysis';
import { ds } from '../app';
import { type MoneyVerdict, heatVerdict } from '../home';
import { costAvailable, costOf, fmtEur, fmtKwh } from '../ui';
import { woodIn } from '../wood';
import { daysBetween, lostText } from '../periods';
import { plural } from '../glossary';
import { lostDays, pairedYears, tooFewDays } from '../measured-days';
import { comparableRecords, referenceLeftOut, stoppedSince } from './offline-rooms';
import { stoveRooms } from './wood-state';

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
  const cmp = comparableRecords(all, from, to); // #346: a room no longer measured is not « en baisse »
  if (!woodCounts(cmp.out)) wood = null;
  const records = pairedYears(cmp.records, from, to, stoppedSince()); // D172: on the days read on both sides
  const first = all.reduce((a, r) => (!a || r.day < a ? r.day : a), '');
  const side = (f: string, t: string) => spentIn(records, f, t, wood, first);
  const now = side(from, to);
  const before = side(minusYears(from), minusYears(to));
  return now.unit === before.unit ? pctChange(now.value, before.value) : pctChange(now.kwh, before.kwh);
}

/**
 * D172: the stove's wood goes with its room: left out of a comparison (`out`, raw ids), its wood
 * is too, or the heat of that room would count on one side of its own absence only.
 */
const woodCounts = (out: Set<string>) => !out.size || stoveRooms().some((id) => !out.has(id));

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
  /** D172: « sur 12 jours relevés (18 perdus) » when days of the period have no reading at all, or ''. */
  lost: string;
  /** D172: « 1 jour relevé sur 26 » when too little was read to compare (then no verdict), or ''. */
  few: string;
}

/**
 * The verdict of [from, to] as the Accueil says it, on its one scope; #433: with the stove's wood
 * of each day (`wood`, verdictWood) counted as heating, this year and in the reference years.
 */
export function homeScope(all: DayRecord[], from: string, to: string, wood: Map<string, [number, number]> | null = null): Scope {
  const off = comparableRecords(all, from, to);
  if (!woodCounts(off.out)) wood = null;
  // #570: a room without readings on one side of a reference year (the water heater missing all
  // year, a radiator added since) is left out of both sides and named, never the reference year
  const both = referenceLeftOut(off.records, from, to);
  const cmp = { records: both.records, left: off.left };
  const elec = money(cmp.records, from, to);
  const h = heatVerdict(cmp.records, from, to, ds!.weather, elec.unit === '€' ? elec.value : null, wood, stoppedSince());
  const w = h.wood;
  const days = daysBetween(from, to);
  const read = days - lostDays(cmp.records, from, to);
  const few = !h.v && tooFewDays(read, days) ? `${plural(read, 'jour relevé', 'jours relevés')} sur ${days}` : '';
  const spent = w ? { value: elec.value + (elec.unit === '€' ? w.eur : w.kwh), unit: elec.unit, kwh: elec.kwh + w.kwh } : elec;
  return { records: h.records, left: cmp.left, spent, elec, wood: !!w, v: h.v, m: h.m, unmeasured: { names: both.names, phrase: both.phrase }, lost: lostText(h.v?.lost ?? 0, days), few };
}
