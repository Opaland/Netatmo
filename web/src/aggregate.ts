// Pure data functions: filtering, bucketing and year-over-year helpers. No DOM here.

import { textCell } from './csv';

export type Category = 'heating' | 'water_heater' | 'ignore';

export interface Room {
  id: string;
  name: string;
  category: Category;
  module_types: string[];
}

export interface Meta {
  home: { id: string; name: string; timezone: string };
  rooms: Room[];
  years: number[];
  first_day: string | null;
  last_day: string | null;
  updated: string;
  hourly_years?: number[];
  station_hourly_years?: number[];
  room30_years?: number[]; // S-1.26: YYYY.room30.enc.json, per-room half hours (loaded on demand)
  month_files?: Partial<Record<'hourly' | 'room30' | 'linky30' | 'station_h', string[]>>; // #988: months with their own file, "YYYY-MM" (month-files.ts)
  month_only_years?: Partial<Record<'hourly' | 'room30' | 'linky30' | 'station_h', number[]>>; // #988: years without a yearly file
  partial_means?: Record<string, string[]>; // #1157: room or station module -> days whose daily mean covers a few hours only
  has_tariffs?: boolean;
  has_temps?: boolean;
  has_linky?: boolean;
  has_roomstate?: boolean; // E13: roomstate.enc.json (hourly room states, daily aggregates)
  has_ha?: boolean; // S-1.18: ha.enc.json (Home Assistant import, daily aggregates per sensor)
  has_meross?: boolean; // #701: meross.enc.json (Meross plugs, finished days, Wh), read on demand (#702)
  has_day_notes?: boolean; // #720: daynotes.enc.json (an unusual day explained by the AI), read on demand
  has_appliance_note?: boolean; // #721: electromenager.enc.json (the appliances of a month commented by the AI)
  has_bilan?: boolean; // #722: bilan.enc.json (the review of a heating season or a year written by the AI)
  has_tariff_note?: boolean; // #794: tarif.enc.json (a new tariff explained by the AI), read on demand
  has_week_note?: boolean; // #793: semaine.enc.json (three lines of the week by an agent), read on demand
  has_ia_questions?: boolean; // #727: questions-ia.enc.json (the answers of a month to the fixed questions, by the AI)
  has_ia_reglages?: boolean; // #792: reglages-ia.enc.json (changes of the schedule chosen by the AI), read on demand
  weather_source?: string | null;
  contract?: unknown; // S-12.1: shared contract periods, validated in contract.ts
  catch_up?: unknown; // #569: what the catch-up asked and got back, read by data-quality.ts catchUpOf
}

export interface DayRecord {
  day: string; // YYYY-MM-DD (local day of the home)
  room: string;
  cat: Category;
  kwh: number;
  /** S-12.2 household view: the raw records a merged « Chambres » day is made of. */
  parts?: DayRecord[];
}

/**
 * The raw per-room records behind these records (#238, #239): a merged « Chambres » day is
 * replaced by its bedrooms. Every computation that looks a room up in another per-room
 * document (tariff detail, estimated days, room states) works on these.
 */
export function rawRecords(records: DayRecord[]): DayRecord[] {
  return records.some((r) => r.parts) ? records.flatMap((r) => r.parts ?? [r]) : records;
}

export type Granularity = 'day' | 'week' | 'month' | 'year';

export interface Filter {
  cats: Set<Category>;
  rooms: Set<string> | null; // null = all rooms
}

export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const CATEGORY_LABEL: Record<Category, string> = { heating: 'Chauffage', water_heater: 'Chauffe-eau', ignore: 'Ignoré' };

/** #532: a day read from the file of `year`, when the day was already read from another file:
 * kept only when `year` is the day's own year (else the first read stays). One rule for every
 * section of the year files (energy, tariffs, temperatures), as the collector's own_year_first. */
export const keepFromYear = (seen: boolean, day: string, year: string): boolean => !seen || day.slice(0, 4) === year;

/** {room: {day: v}} of one year file into `into`, by keepFromYear. The keys may be days, hours or
 * half hours ("YYYY-MM-DD…"): their first four characters are their year. `as` converts a value
 * (Wh to kWh for the hours). #550: the fine series (hours, half hours, station, curve) too. */
export function mergeYear<V, W = V>(
  o: Record<string, Record<string, V>> | undefined,
  year: string | number,
  into: Map<string, Map<string, W>>,
  as: (v: V) => W = (v) => v as unknown as W,
): void {
  for (const [room, days] of Object.entries(o ?? {})) {
    const m = into.get(room) ?? new Map<string, W>();
    mergeFlatYear(days, year, m, as);
    into.set(room, m);
  }
}

/** {key: v} of one year file into `into`, by keepFromYear (the Linky curve has no room level). */
export function mergeFlatYear<V, W = V>(o: Record<string, V> | undefined, year: string | number, into: Map<string, W>, as: (v: V) => W = (v) => v as unknown as W): void {
  const y = String(year);
  for (const [k, v] of Object.entries(o ?? {})) if (keepFromYear(into.has(k), k, y)) into.set(k, as(v));
}

/**
 * Flatten {year: {daily: {room: {day: Wh}}}} into kWh records. #532: a room-day found in two year
 * files is one record, never two added: the file of the day's own year wins, else the first read
 * (the rule of the collector, storage.py `own_year_first`; the data audit names such days).
 */
export function toRecords(meta: Meta, years: Record<string, Record<string, Record<string, number>>>): DayRecord[] {
  const cat = new Map(meta.rooms.map((r) => [r.id, r.category] as const));
  const seen = new Map<string, DayRecord>();
  for (const [year, daily] of Object.entries(years)) {
    for (const [room, days] of Object.entries(daily)) {
      const c = cat.get(room) ?? 'heating';
      if (c === 'ignore') continue;
      for (const [day, wh] of Object.entries(days)) {
        const k = `${room}|${day}`;
        if (keepFromYear(seen.has(k), day, year)) seen.set(k, { day, room, cat: c, kwh: wh / 1000 });
      }
    }
  }
  return [...seen.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

export function applyFilter(records: DayRecord[], f: Filter): DayRecord[] {
  return records.filter((r) => f.cats.has(r.cat) && (!f.rooms || f.rooms.has(r.room)));
}

// ------------------------------------------------------------------ dates
const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  // most steps stay between the 1st and the 28th: no Date, the walks over years of days are quick
  const d28 = Number(day.slice(8)) + n;
  if (day.length === 10 && d28 >= 1 && d28 <= 28 && Number.isInteger(d28)) return `${day.slice(0, 8)}${d28 < 10 ? '0' : ''}${d28}`;
  const d = toDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

/** Same calendar day one year earlier (29 Feb → 28 Feb). */
export function minusYears(day: string, n = 1): string {
  const y = Number(day.slice(0, 4)) - n;
  const md = day.slice(5);
  return md === '02-29' ? `${y}-02-28` : `${y}-${md}`;
}

/** The « room » of the stove's wood among the day records: no device, never read nor lost. */
export const WOOD_ROOM = '\u0000bois';

/** The day `day` is compared with `n` years earlier, or null for a 29 February without one: it goes alone. */
export function pairOf(day: string, n = 1): string | null {
  const before = minusYears(day, n);
  return before.slice(5) === day.slice(5) ? before : null;
}

export function dayOfYear(day: string): number {
  const d = toDate(day);
  return Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000);
}

/** Monday of the ISO week containing `day`. */
export function weekStart(day: string): string {
  const d = toDate(day);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return fmt(d);
}

export function bucketKey(day: string, g: Granularity): string {
  switch (g) {
    case 'day':
      return day;
    case 'week':
      return weekStart(day);
    case 'month':
      return day.slice(0, 7);
    case 'year':
      return day.slice(0, 4);
  }
}

export function bucketLabel(key: string, g: Granularity): string {
  if (g === 'year') return key;
  if (g === 'month') return `${MONTHS_SHORT[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const d = toDate(key);
  const base = `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${key.slice(0, 4)}`;
  return g === 'week' ? `sem. du ${base}` : base;
}

/** Every bucket between two days, in order, including empty ones. */
export function bucketKeys(from: string, to: string, g: Granularity): string[] {
  // Day-by-day walk: a few thousand iterations at most, and correct for every granularity.
  const keys: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = bucketKey(d, g);
    if (k !== keys[keys.length - 1]) keys.push(k);
  }
  return keys;
}

// ------------------------------------------------------------------ aggregation
export interface SeriesSet {
  keys: string[];
  groups: Map<string, number[]>; // group id -> value per key
  /** #570: group id -> per key, whether a record exists (an empty bucket is a missing measure, not 0). */
  seen: Map<string, boolean[]>;
}

/** Sum records per bucket, split by `groupOf` (category, room, or a single group). */
export function aggregate(
  records: DayRecord[],
  from: string,
  to: string,
  g: Granularity,
  groupOf: (r: DayRecord) => string,
): SeriesSet {
  const keys = bucketKeys(from, to, g);
  const index = new Map(keys.map((k, i) => [k, i]));
  const groups = new Map<string, number[]>();
  const seen = new Map<string, boolean[]>();
  for (const r of records) {
    if (r.day < from || r.day > to) continue;
    const i = index.get(bucketKey(r.day, g));
    if (i === undefined) continue;
    const id = groupOf(r);
    let arr = groups.get(id);
    if (!arr) groups.set(id, (arr = new Array(keys.length).fill(0)));
    arr[i] += r.kwh;
    let s = seen.get(id);
    if (!s) seen.set(id, (s = new Array(keys.length).fill(false)));
    s[i] = true;
  }
  return { keys, groups, seen };
}

/** #570: the values of a group, null for a bucket without any record of it (never drawn nor added as 0). */
export const measuredValues = (set: SeriesSet, id: string, round = (v: number) => v): (number | null)[] =>
  set.groups.get(id)!.map((v, i) => (set.seen.get(id)?.[i] ? round(v) : null));

export function total(records: DayRecord[], from: string, to: string): number {
  let s = 0;
  for (const r of records) if (r.day >= from && r.day <= to) s += r.kwh;
  return s;
}

export function totalsBy<K extends string>(records: DayRecord[], from: string, to: string, key: (r: DayRecord) => K) {
  const m = new Map<K, number>();
  for (const r of records) if (r.day >= from && r.day <= to) m.set(key(r), (m.get(key(r)) ?? 0) + r.kwh);
  return m;
}

/** Monthly totals per calendar year: year -> 12 values (null for months with no data at all). */
export function monthlyByYear(records: DayRecord[]): Map<number, (number | null)[]> {
  const out = new Map<number, (number | null)[]>();
  for (const r of records) {
    const y = Number(r.day.slice(0, 4));
    const m = Number(r.day.slice(5, 7)) - 1;
    let arr = out.get(y);
    if (!arr) out.set(y, (arr = new Array(12).fill(null)));
    arr[m] = (arr[m] ?? 0) + r.kwh;
  }
  return out;
}

/** Heating seasons run September → August; key "2024-2025". */
export function seasonOf(day: string): string {
  const y = Number(day.slice(0, 4));
  return Number(day.slice(5, 7)) >= 9 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
export const SEASON_MONTHS = [8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7]; // month indexes, Sept first

export function monthlyBySeason(records: DayRecord[]): Map<string, (number | null)[]> {
  const out = new Map<string, (number | null)[]>();
  for (const r of records) {
    const s = seasonOf(r.day);
    const i = SEASON_MONTHS.indexOf(Number(r.day.slice(5, 7)) - 1);
    let arr = out.get(s);
    if (!arr) out.set(s, (arr = new Array(12).fill(null)));
    arr[i] = (arr[i] ?? 0) + r.kwh;
  }
  return out;
}

/**
 * Index of a day on a leap-year axis (#245): 1 Jan = 0, 29 Feb = 59, 1 Mar = 60 in every
 * year, so that the same date lines up across leap and non-leap years.
 */
export function leapDayIndex(day: string): number {
  return dayOfYear(day) + (!isLeapYear(Number(day.slice(0, 4))) && day.slice(5) >= '03-01' ? 1 : 0);
}

/** The Gregorian rule (revue de code v3.0: one rule, written once; `% 4` alone was wrong in 2100). */
export const isLeapYear = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Days of the calendar year of `day` (365 or 366). */
export const daysInYear = (day: string): number => (isLeapYear(Number(day.slice(0, 4))) ? 366 : 365);

/** One day's share of a yearly amount (a subscription in € per year), by the length of that day's year. */
export const dayShareOfYear = (perYear: number, day: string): number => perYear / daysInYear(day);

/**
 * Running total per day on a leap-year axis (index 0 = 1 Jan, 59 = 29 Feb, 365 = 31 Dec);
 * null before the first and after the last day with data. In a non-leap year, 29 Feb repeats 28 Feb (#245).
 * `breaks`: days drawn as a gap (estimated or lost days, #297) while the total goes on.
 */
export function cumulativeByYear(records: DayRecord[], lastDay: string, breaks?: Set<string>): Map<number, (number | null)[]> {
  const daily = new Map<number, number[]>();
  let first = '';
  for (const r of records) {
    const y = Number(r.day.slice(0, 4));
    let arr = daily.get(y);
    if (!arr) daily.set(y, (arr = new Array(366).fill(0)));
    arr[leapDayIndex(r.day)] += r.kwh;
    if (!first || r.day < first) first = r.day;
  }
  const gaps = new Map<number, Set<number>>();
  for (const d of breaks ?? []) {
    const y = Number(d.slice(0, 4));
    if (!gaps.has(y)) gaps.set(y, new Set());
    gaps.get(y)!.add(leapDayIndex(d));
  }
  const out = new Map<number, (number | null)[]>();
  for (const [y, arr] of daily) {
    const stop = y === Number(lastDay.slice(0, 4)) ? leapDayIndex(lastDay) : 365;
    // first data year: nothing is drawn before the collection started
    const start = y === Number(first.slice(0, 4)) ? leapDayIndex(first) : 0;
    const g = gaps.get(y);
    let acc = 0;
    out.set(
      y,
      arr.map((v, i) => {
        acc += v;
        return i > stop || i < start || g?.has(i) ? null : acc;
      }),
    );
  }
  return out;
}

export function pctChange(now: number, before: number): number | null {
  return before > 0 ? ((now - before) / before) * 100 : null;
}

/** Under this many degree days, a span is too mild for a heating per degree day (#464; #152). */
export const MIN_DJU_SPAN = 50;

/**
 * #638: the change of a ratio, after vs before, in % (pctChange), or null when either side is
 * unknown or the before is zero: a screen never writes « +∞ % » nor « NaN % ».
 */
export const ratioChange = (after: number | null, before: number | null): number | null => (after === null || before === null ? null : pctChange(after, before));

/** The records of the days that HAVE an outdoor temperature: what a heating per degree day may
 * divide (#841; the collector's `heat_on_weather`). A day without one counts no degree day, so its
 * heating would inflate the ratio. */
export const onWeather = <T extends { day: string }>(records: T[], weather: { has(day: string): boolean }): T[] =>
  records.filter((r) => weather.has(r.day));

const kwhOf = (records: { kwh: number }[]) => records.reduce((s, r) => s + r.kwh, 0);

/** Heating kWh per degree day of a span, on the days that have a temperature (onWeather). */
export const kwhPerDju = (heat: { day: string; kwh: number }[], weather: { has(day: string): boolean }, dju: number): number => kwhOf(onWeather(heat, weather)) / dju;

/**
 * The heating of `span` as it would have been at `perDju`: perDju × its degree days, plus, as
 * measured, the heating of its days without a temperature (no cold to set them against, so they
 * add nothing to the gap: onWeather, on the side that is multiplied).
 */
export const heatAtPerDju = (perDju: number, dju: number, span: { day: string; kwh: number }[], weather: { has(day: string): boolean }): number =>
  perDju * dju + kwhOf(span) - kwhOf(onWeather(span, weather));

/**
 * #638: « à climat égal » — the change of heating kWh per degree day between two spans, in %. The
 * one rule of every screen that writes it (Année par année, rapport annuel and anonymised, the
 * goal of a room, Questions types): null when either span has `minDju` degree days or fewer (too
 * mild to divide by, MIN_DJU_SPAN by default; a month passes its own, smaller threshold) or when
 * the before has no heating.
 */
export function perDjuChange(now: number, nowDju: number, before: number, beforeDju: number, minDju = MIN_DJU_SPAN): number | null {
  if (!(nowDju > minDju && beforeDju > minDju)) return null; // no heating before: null by ratioChange
  return ratioChange(now / nowDju, before / beforeDju);
}

// ------------------------------------------------------------------ CSV
export function toCsv(records: DayRecord[], rooms: Room[]): string {
  const name = new Map(rooms.map((r) => [r.id, r.name]));
  const lines = ['date;piece;categorie;kwh'];
  for (const r of records) {
    lines.push([r.day, textCell(name.get(r.room) ?? r.room, ';'), CATEGORY_LABEL[r.cat], r.kwh.toFixed(3).replace('.', ',')].join(';'));
  }
  return lines.join('\n') + '\n';
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** #359: a day that exists (the pattern alone lets 2026-02-30 through, read by Date as 2 March). */
export const isDay = (s: string) => {
  if (!DAY_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
};
