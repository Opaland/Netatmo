// The days a device was really read, on both sides of a comparison (D172). A lost day is not a
// saving: left as it is, a month with 41 days lost at Intuis reads « −38 % », and February against
// the eleven days kept of the February before, « +92 %, surtout des usages ». Pure functions, no DOM.
import { type DayRecord, addDays, minusYears, rawRecords } from './aggregate';
import { WOOD_ROOM } from './wood';

/** Rooms switched off on purpose (raw id -> first day): from then on a day without reading is a real 0. */
export type StoppedSince = ReadonlyMap<string, string>;
const NONE: StoppedSince = new Map();

/** Raw room -> the days it was read. */
export function daysRead(records: DayRecord[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const r of rawRecords(records)) (out.get(r.room) ?? out.set(r.room, new Set()).get(r.room)!).add(r.day);
  return out;
}

/**
 * Was this room read that day, or known to use nothing (switched off on purpose)? A day no other
 * device was read, the silence of a room switched off says nothing either: counted as a real 0, the
 * room kept its past expected over the days lost for the rest of the home, a saving that grew with
 * each lost day. An empty date is always known (the stove's wood, no device).
 */
export const wasRead = (read: Map<string, Set<string>>, room: string, day: string, stopped: StoppedSince = NONE): boolean => {
  if (read.get(room)?.has(day)) return true;
  const since = stopped.get(room);
  if (since === undefined || day < since) return false;
  if (since === '') return true;
  const others = [...read].filter(([r]) => (stopped.get(r) ?? '9999') > day);
  return !others.length || others.some(([, days]) => days.has(day));
};

/** The days of [from, to] no device was read (the stove's wood is no reading). */
export function lostDays(records: DayRecord[], from: string, to: string): number {
  const read = new Set<string>();
  for (const r of records) if (r.room !== WOOD_ROOM && r.day >= from && r.day <= to) read.add(r.day);
  let lost = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!read.has(d)) lost++;
  return lost;
}

/**
 * Too few days left to conclude: under a week, and under half of the period (the 3rd of the month
 * with one day lost still says something; one day read out of thirty does not). One rule for the
 * verdict, « Expliquer un mois » and the questions.
 */
export const tooFewDays = (kept: number, total: number): boolean => kept < total && kept < 7 && kept * 2 < total;

/** The records whose room and day pass, a group of the household view keeping its other bedrooms. */
export function keepDays(records: DayRecord[], keep: (room: string, day: string) => boolean): DayRecord[] {
  const out: DayRecord[] = [];
  for (const r of records) {
    if (!r.parts) {
      if (keep(r.room, r.day)) out.push(r);
      continue;
    }
    const parts = r.parts.filter((p) => keep(p.room, r.day));
    if (parts.length === r.parts.length) out.push(r);
    else if (parts.length) out.push({ ...r, kwh: parts.reduce((n, p) => n + p.kwh, 0), parts });
  }
  return out;
}

/**
 * [from, to] and the same days a year earlier, room by room on the days read on both sides. A day
 * outside the two windows is left out as well.
 */
export function pairedYears(records: DayRecord[], from: string, to: string, stopped: StoppedSince = NONE): DayRecord[] {
  const read = daysRead(records);
  const pf = minusYears(from);
  const pt = minusYears(to);
  // the days of this year each day of the last one is compared with (28 February: two in a leap year)
  const after = new Map<string, string[]>();
  for (let d = from; d <= to; d = addDays(d, 1)) (after.get(minusYears(d)) ?? after.set(minusYears(d), []).get(minusYears(d))!).push(d);
  return keepDays(records, (room, day) => {
    if (day >= from && day <= to) return wasRead(read, room, minusYears(day), stopped);
    if (day >= pf && day <= pt) return !!after.get(day)?.some((d) => wasRead(read, room, d, stopped));
    return false;
  });
}

export interface CommonDays {
  /** The records of both windows on the days kept, without the rooms left out. */
  records: DayRecord[];
  /** Days kept, and days of the window. */
  kept: number;
  total: number;
  /** The days left out, of both windows. */
  skip: Set<string>;
  /** Rooms read on half of those days or fewer: left out, so that they do not empty the comparison. */
  out: Set<string>;
}

/**
 * The same two windows on whole days: a day (and its day a year earlier) counts when every room
 * was read on both. What a comparison « à climat égal » needs: one set of days for the kWh and for
 * the cold. `back`: against the year before, or the one `back` years before (two winters picked).
 */
export function commonDays(records: DayRecord[], from: string, to: string, stopped: StoppedSince = NONE, back = 1): CommonDays {
  const read = daysRead(records);
  const before = (d: string) => minusYears(d, back);
  const pf = before(from);
  const pt = before(to);
  const inside = (d: string) => (d >= from && d <= to) || (d >= pf && d <= pt);
  const rooms = [...read].filter(([, days]) => [...days].some(inside)).map(([room]) => room);
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const both = (room: string, d: string) => wasRead(read, room, d, stopped) && wasRead(read, room, before(d), stopped);
  // lost for every device on one side: no room is to blame
  const some = days.filter((d) => rooms.some((r) => wasRead(read, r, d, stopped)) && rooms.some((r) => wasRead(read, r, before(d), stopped)));
  const out = new Set(rooms.filter((r) => some.filter((d) => both(r, d)).length * 2 <= some.length));
  const left = rooms.filter((r) => !out.has(r));
  const kept = left.length ? some.filter((d) => left.every((r) => both(r, d))) : [];
  const count = new Set(kept.flatMap((d) => [d, before(d)]));
  const total = days.length;
  // every day of the year before too: its 29 February is the day of none, its cold went with no kWh
  for (let d = pf; d <= pt; d = addDays(d, 1)) days.push(d);
  const skip = new Set(days.filter((d) => !count.has(d)));
  return { records: keepDays(records, (room, d) => count.has(d) && !out.has(room)), kept: kept.length, total, skip, out };
}
