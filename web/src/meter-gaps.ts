// The days the meter was not read (a Linky outage): what they stand for in a bill. The average of the other
// days is wrong by hundreds of euros when the hole is in winter and the period a year: such a day counts
// as the same days a year earlier (or two, up to four), at the pace of the days read both years (the rule of the heating, #1001).
import { addDays, minusYears } from './aggregate';
import { PACE_MAX, paceRatio } from './periods';

/** Days read both years under which no pace is told. */
export const MIN_PACE_DAYS = 7;

type DayValue = (day: string) => number | undefined;

/** The ratio of pairedPace without its floor: a home left empty uses nothing, its lost days neither. */
function rawPace(valueOf: DayValue, from: string, to: string, minDays: number, back = 1): number | null {
  let now = 0;
  let before = 0;
  let days = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const a = valueOf(d);
    const b = valueOf(minusYears(d, back));
    if (a === undefined || b === undefined) continue;
    now += a;
    before += b;
    days++;
  }
  return days >= minDays && before > 0 ? now / before : null;
}

/** This period against the same days a year earlier (`back` years), on the days read BOTH years only, kept between ½ and 2 for a projection; null when too few. */
export function pairedPace(valueOf: DayValue, from: string, to: string, minDays = MIN_PACE_DAYS, back = 1): number | null {
  const pace = rawPace(valueOf, from, to, minDays, back);
  return pace === null ? null : paceRatio(pace);
}

/** The week around `day`, on the days read: one day alone says as much of the weekday as of the season. */
function around(valueOf: DayValue, day: string): number | null {
  let sum = 0;
  let n = 0;
  for (let i = -3; i <= 3; i++) {
    const v = valueOf(addDays(day, i));
    if (v === undefined) continue;
    sum += v;
    n++;
  }
  return n ? sum / n : null;
}

/** The nearest year that read those days, up to four back (as the references of the projection). */
function earlier(valueOf: DayValue, day: string): number | null {
  for (let k = 1; k <= 4; k++) {
    const v = around(valueOf, minusYears(day, k));
    if (v !== null) return v;
  }
  return null;
}

export interface MissedMeter {
  days: number;
  kwh: number;
  /** Of `days`, those counted as in an earlier year; the others stand at the average of the days read. */
  asYearBefore: number;
}

/** What the days without a reading of [from, to] stand for; nothing read at all: 0 kWh, the caller says no. */
export function missedMeter(valueOf: DayValue, from: string, to: string): MissedMeter {
  const holes: string[] = [];
  let read = 0;
  let sum = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const v = valueOf(d);
    if (v === undefined) holes.push(d);
    else {
      sum += v;
      read++;
    }
  }
  const raw = holes.length ? rawPace(valueOf, from, to, MIN_PACE_DAYS) : null;
  // #1219: the ceiling of the projection holds here too (a home empty last year told twenty times too much)
  const pace = raw === null ? null : Math.min(PACE_MAX, raw);
  const mean = read ? sum / read : 0;
  let kwh = 0;
  let asYearBefore = 0;
  for (const d of holes) {
    const before = pace === null ? null : earlier(valueOf, d);
    if (before !== null) asYearBefore++;
    kwh += before === null ? mean : before * pace!;
  }
  return { days: holes.length, kwh, asYearBefore };
}

/** « comptés à la moyenne des autres jours », « comptés comme les mêmes jours d’une année passée, au rythme des jours relevés ». */
export function missedWords(m: MissedMeter): string {
  const s = m.days > 1 ? 's' : '';
  const year = 'comme les mêmes jours d’une année passée, au rythme des jours relevés';
  if (!m.asYearBefore) return `compté${s} à la moyenne des autres jours`;
  if (m.asYearBefore === m.days) return `compté${s} ${year}`;
  return `compté${s} ${year} (${m.asYearBefore}), ou à la moyenne des autres jours (${m.days - m.asYearBefore})`;
}
