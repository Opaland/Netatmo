// Pure analysis helpers: cost, degree days, energy signature, projection, verdict, profiles.

import { type DayRecord, MIN_DJU_SPAN, WOOD_ROOM, addDays, dayOfYear, dayShareOfYear, heatAtPerDju, isDay, kwhPerDju, minusYears, monthlyByYear, onWeather, pairOf, pctChange, rawRecords, seasonOf } from './aggregate';
import { PACE_MIN_DAYS, daysBetween, paceRatio } from './periods';

// ------------------------------------------------------------------ cost
export interface Prices {
  base: number | null; // €/kWh, single tariff (and days without tariff detail)
  t1: number | null; // €/kWh, tariff column $1
  t2: number | null; // €/kWh, tariff column $2
  sub: number | null; // € per month, subscription
}
export const NO_PRICES: Prices = { base: null, t1: null, t2: null, sub: null };
export const hasPrices = (p: Prices) => p.base !== null || p.t1 !== null || p.t2 !== null;

/** Tariff detail: room -> day -> [kWh $0, kWh $1, kWh $2]. */
export type TariffMap = Map<string, Map<string, [number, number, number]>>;

/**
 * Energy cost of the records (subscription excluded). Without a single price, the kWh without tariff detail follow the
 * share of the two columns measured in the room, else in the home (as the regulated prices, energyCostTrve): all at the
 * first column, the water heater was priced in peak hours.
 */
export function energyCost(records: DayRecord[], tariffs: TariffMap, p: Prices): number {
  const { t1, t2 } = p;
  const mix = p.base === null && t1 !== null && t2 !== null ? { t1, t2, shares: offPeakShares(tariffs, 2) } : null;
  const flat = p.base ?? t1 ?? t2 ?? 0;
  let eur = 0;
  for (const r of rawRecords(records)) {
    const second = mix ? (mix.shares.perRoom.get(r.room) ?? mix.shares.overall) : 0;
    const base = mix ? second * mix.t2 + (1 - second) * mix.t1 : flat;
    const t = tariffs.get(r.room)?.get(r.day);
    if (t && (p.t1 !== null || p.t2 !== null)) {
      eur += t[0] * base + t[1] * (p.t1 ?? base) + t[2] * (p.t2 ?? base);
    } else {
      eur += r.kwh * base;
    }
  }
  return eur;
}

export function subscriptionCost(from: string, to: string, p: Prices): number {
  if (!p.sub) return 0;
  // D103: each day is its share of its own year (365 or 366 days), as the regulated subscriptions
  let eur = 0;
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const a = from > `${y}-01-01` ? from : `${y}-01-01`;
    const b = to < `${y}-12-31` ? to : `${y}-12-31`;
    const days = (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000 + 1;
    eur += days * dayShareOfYear(p.sub * 12, a);
  }
  return eur;
}

/** Which tariff column is "heures creuses": the one where the water heater runs most. */
export function offPeakColumn(tariffs: TariffMap, waterRooms: string[]): 1 | 2 | null {
  let c1 = 0;
  let c2 = 0;
  for (const room of waterRooms) for (const t of tariffs.get(room)?.values() ?? []) (c1 += t[1]), (c2 += t[2]);
  if (c1 + c2 === 0) return null;
  return c2 >= c1 ? 2 : 1;
}

export function tariffSplit(records: DayRecord[], tariffs: TariffMap): [number, number, number, number] {
  // [$0, $1, $2, without detail]
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (const r of rawRecords(records)) {
    const t = tariffs.get(r.room)?.get(r.day);
    if (t) (out[0] += t[0]), (out[1] += t[1]), (out[2] += t[2]);
    else out[3] += r.kwh;
  }
  return out;
}

// ------------------------------------------------------------------ weather
export type Weather = Map<string, [number, number, number]>; // day -> [min, max, mean]
/**
 * #464: the base and the method of the degree days are a CHOICE, not a measure of the home:
 * - base 18 °C, the base Météo-France and the energy statistics publish (DJU « chauffage »),
 *   so a total can be read against any public figure; a base of the home's own (the outdoor
 *   temperature below which it really heats, ~15-16 °C on the signature) would need its own
 *   data to be set and is NOT invented here (AGENTS.md §2) — the signature shows it instead;
 * - the « méthode météo »: 18 − (min + max) / 2 each day, 0 when it is warmer, every day of the
 *   year. Not the COSTIC method (min / max weighted on mild days, ~3 % more over a year).
 * Same rule in the collector (collector/weather.py DJU_BASE, degree_days), kept equal by
 * web/src/dju.test.ts. Measured on the public Météo-France data of Lyon-Bron (pytest -m reseau,
 * test_degres_jours_*): 2 030 DJ in 2025 with this method, 2 226 on average over 1991-2020 and
 * 2 379 over 1981-2010 — « 2 300 à 2 500 » is an older normal, not an error of the base.
 */
export const DJU_BASE = 18;

/** Degree days (méthode météo : base 18 °C, moyenne de min et max). */
export function dju(w: [number, number, number]): number {
  return Math.max(0, DJU_BASE - (w[0] + w[1]) / 2);
}

export function djuBetween(weather: Weather, from: string, to: string): { dju: number; days: number } {
  let s = 0;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const w = weather.get(d);
    if (w) (s += dju(w)), n++;
  }
  return { dju: s, days: n };
}

/**
 * DJU per (year, month) and the average month over the months with 28 days of weather at least. The
 * month still running on `last` (the last day of the data; never before the last day of the weather)
 * is no average month yet: it enters once over (#1173).
 */
export function monthlyDju(weather: Weather, last = ''): { byYear: Map<number, number[]>; normal: number[] } {
  const byYear = new Map<number, number[]>();
  const count = new Map<number, number[]>();
  for (const [day, w] of weather) {
    const y = Number(day.slice(0, 4));
    const m = Number(day.slice(5, 7)) - 1;
    if (!byYear.has(y)) byYear.set(y, new Array(12).fill(0)), count.set(y, new Array(12).fill(0));
    byYear.get(y)![m] += dju(w);
    count.get(y)![m]++;
    if (day > last) last = day;
  }
  const running = last && addDays(last, 1).slice(0, 7) === last.slice(0, 7) ? last.slice(0, 7) : '';
  const normal = new Array(12).fill(0).map((_, m) => {
    const full = [...byYear.keys()].filter((y) => count.get(y)![m] >= 28 && `${y}-${String(m + 1).padStart(2, '0')}` !== running);
    return full.length ? full.reduce((s, y) => s + byYear.get(y)![m], 0) / full.length : 0;
  });
  return { byYear, normal };
}

/**
 * « Hiver contre hiver » at equal climate: the total of the older span as it would have been with
 * the cold of the newer one (heating by degree day, the rest as measured). Null when either span
 * is too mild (MIN_DJU_SPAN).
 */
export function atColdOf(records: DayRecord[], weather: Weather, newer: readonly [string, string], older: readonly [string, string]): number | null {
  const within = ([f, t]: readonly [string, string], cat?: string) => records.filter((r) => r.day >= f && r.day <= t && (!cat || r.cat === cat));
  const da = djuBetween(weather, ...newer).dju;
  const db = djuBetween(weather, ...older).dju;
  if (!(da > MIN_DJU_SPAN && db > MIN_DJU_SPAN)) return null;
  const sum = (r: DayRecord[]) => r.reduce((s, x) => s + x.kwh, 0);
  const heatOlder = within(older, 'heating');
  const perDju = kwhPerDju(heatOlder, weather, db);
  return heatAtPerDju(perDju, da, within(newer, 'heating'), weather) + sum(within(older)) - sum(heatOlder);
}

/** The records of a month where a room lost some days, raised to the days it was not read (#1033). */
function ownDays(records: DayRecord[], weather: Weather, last: string, lost: LostDays): DayRecord[] {
  const raw = rawRecords(records);
  const has = new Map<string, Set<string>>();
  for (const r of raw) if (lost.has(r.room)) (has.get(r.room) ?? has.set(r.room, new Set()).get(r.room)!).add(r.day);
  const heated = new Set(raw.filter((r) => r.cat === 'heating').map((r) => r.day)); // read by one radiator at least
  const factors = new Map<string, number>();
  const factor = (r: DayRecord): number => {
    const month = r.day.slice(0, 7);
    const key = `${r.room}|${month}`;
    const known = factors.get(key);
    if (known !== undefined) return known;
    const gone = lost.get(r.room);
    let [read, all, days] = [0, 0, 0]; // degree days of a radiator, days of a water heater
    for (let d = `${month}-01`; d.startsWith(month) && d <= last; d = addDays(d, 1)) {
      const seen = has.get(r.room)!.has(d);
      if (!seen && !gone?.has(d)) continue; // before its first day, or switched off on purpose
      if (r.cat === 'heating' && !heated.has(d)) continue; // nobody read: climateMonthly leaves its cold out
      const w = r.cat === 'heating' ? (weather.has(d) ? dju(weather.get(d)!) : 0) : 1;
      all += w;
      if (seen) (read += w), days++;
    }
    const f = days >= 7 && read > 0 ? all / read : 1;
    factors.set(key, f);
    return f;
  };
  return raw.map((r) => (lost.has(r.room) ? { ...r, kwh: r.kwh * factor(r) } : r));
}

/**
 * Too few days read to conclude: under a week, and under half of the period (the 3rd of the month with
 * one day lost still says something; one day read out of thirty does not).
 */
export const tooFewDays = (read: number, total: number): boolean => read < total && read < 7 && read * 2 < total;

/**
 * Each month at the climate of an average month: heating × (DJU of an average month / DJU of that
 * month), from its days with a temperature (onWeather), plus the rest unchanged. The month of
 * `last`, still running, is compared with the same share of an average month, over its degree
 * days up to `last`. `lost` (#1000): the cold of a day no radiator was read is not counted (it would
 * read as a saving), and a month with under a week read has no value. A room lost while others are read
 * counts the cold of its own days, a water heater its own days (#1033); under a week, as measured.
 */
export function climateMonthly(measuredRecords: DayRecord[], weather: Weather, last: string, lost: LostDays = new Map()): Map<number, (number | null)[]> {
  const records = lost.size ? ownDays(measuredRecords, weather, last, lost) : measuredRecords;
  const heating = records.filter((r) => r.cat === 'heating');
  const heat = monthlyByYear(heating);
  const measured = monthlyByYear(onWeather(heating, weather));
  const other = monthlyByYear(records.filter((r) => r.cat !== 'heating'));
  const { normal } = monthlyDju(weather, last);
  const read = new Set(heating.map((r) => r.day));
  const radiators = new Set(rawRecords(heating).map((r) => r.room));
  const unread = new Set([...lost].filter(([room]) => radiators.has(room)).flatMap(([, days]) => [...days].filter((d) => !read.has(d))));
  // an archive begun in the middle of a month has no first half of it: its cold is no saving either
  const start = [...read].sort()[0];
  if (start) for (let d = `${start.slice(0, 7)}-01`; d < start; d = addDays(d, 1)) unread.add(d);
  // the hot water of that first month, brought to the whole month as the heating is
  const firstOther = records.reduce((a, r) => (r.cat !== 'heating' && (!a || r.day < a) ? r.day : a), '');
  const cold = monthlyDju(new Map([...weather].filter(([d]) => !unread.has(d) && d <= last))).byYear;
  const out = new Map<number, (number | null)[]>();
  for (const y of new Set([...heat.keys(), ...other.keys()])) {
    out.set(
      y,
      new Array(12).fill(0).map((_, m) => {
        const h = heat.get(y)?.[m] ?? null;
        const o = other.get(y)?.[m] ?? null;
        if (h === null && o === null) return null;
        const running = y === Number(last.slice(0, 4)) && m === Number(last.slice(5, 7)) - 1;
        // the weather is written up to the day of the collection, the readings stop at `last`: the
        // running month counts its degree days up to `last` only, as its share of an average month does
        const dj = cold.get(y)?.[m] ?? 0;
        const length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        const days = running ? Number(last.slice(8, 10)) : length;
        const gone = [...unread].filter((d) => d.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`)).length;
        if (h !== null && gone && days - gone < 7) return null;
        const share = days / length;
        const nm = normal[m] * share;
        const hw = measured.get(y)?.[m] ?? 0;
        const hc = h === null ? 0 : dj > 5 && nm > 5 ? (hw * nm) / dj : h;
        const late = firstOther.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`) ? Number(firstOther.slice(8)) - 1 : 0;
        return hc + (o ?? 0) * (days - late >= 7 ? days / (days - late) : 1);
      }),
    );
  }
  return out;
}

// ------------------------------------------------------------------ signature
export interface Fit {
  slope: number; // kWh per °C (negative: colder → more)
  intercept: number;
  r2: number;
  balance: number | null; // °C where heating reaches zero
  n: number;
}

export function linearFit(points: [number, number][]): Fit | null {
  const n = points.length;
  if (n < 10) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of points) (sx += x), (sy += y), (sxx += x * x), (sxy += x * y), (syy += y * y);
  const den = n * sxx - sx * sx;
  if (den === 0) return null;
  const slope = (n * sxy - sx * sy) / den;
  const intercept = (sy - slope * sx) / n;
  const ssTot = syy - (sy * sy) / n;
  const ssRes = points.reduce((s, [x, y]) => s + (y - (slope * x + intercept)) ** 2, 0);
  return { slope, intercept, r2: ssTot > 0 ? 1 - ssRes / ssTot : 0, balance: slope < 0 ? -intercept / slope : null, n };
}

/** Daily heating kWh vs outdoor mean temperature, grouped by heating season. */
export function signaturePoints(records: DayRecord[], weather: Weather): Map<string, [number, number, string][]> {
  const perDay = new Map<string, number>();
  for (const r of records) if (r.cat === 'heating') perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.kwh);
  const out = new Map<string, [number, number, string][]>();
  for (const [day, kwh] of perDay) {
    const w = weather.get(day);
    if (!w) continue;
    const s = seasonOf(day);
    if (!out.has(s)) out.set(s, []);
    out.get(s)!.push([w[2], kwh, day]);
  }
  return out;
}

/**
 * Heating days a season needs before the app draws a conclusion from it. fitSeason answers from ten
 * points (the alert of the day after, collector/unusual.py, holds the same); ten days do not make a
 * season's estimate, nor « le chauffage a suivi la météo ».
 */
export const MIN_SEASON_DAYS = 30;

/**
 * Heating days judged in the best measured season: a home followed for years is not told « too few
 * days » each autumn, a home installed twelve days ago is.
 */
export function judgedDays(records: DayRecord[], weather: Weather, exclude: Set<string> = new Set()): number {
  return Math.max(0, ...judgedSeasons(records, weather, exclude).map((s) => s.heating.length));
}

/** Why there is no simulation of the heating yet: no heating in the selection, no weather, or too few days. */
export function noSimulationText(records: DayRecord[]): string {
  return records.some((r) => r.cat === 'heating')
    ? `Pas encore de simulation : il faut la météo et ${MIN_SEASON_DAYS} jours de chauffage relevés dans une saison.`
    : 'La sélection ne contient pas de chauffage : choisissez « Tout » ou « Chauffage ».';
}

/** The seasons with a fit and their heating days: the only days `anomalies` can call unusual. */
export function judgedSeasons(records: DayRecord[], weather: Weather, exclude: Set<string> = new Set()): { fit: Fit; heating: [number, number, string][] }[] {
  const out: { fit: Fit; heating: [number, number, string][] }[] = [];
  for (const all of signaturePoints(records, weather).values()) {
    const pts = all.filter((p) => !exclude.has(p[2]));
    const fit = fitSeason(pts);
    if (fit) out.push({ fit, heating: pts.filter(([t, k]) => t < 15 && k > 0.2) });
  }
  return out;
}

/** Fit only heating days (outdoor below 15 °C and some consumption). */
export function fitSeason(points: [number, number, string][]): Fit | null {
  return linearFit(points.filter(([t, k]) => t < 15 && k > 0.2).map(([t, k]) => [t, k]));
}

// ------------------------------------------------------------------ projection & verdict
/** First day with data in these records ('' when there is none). */
export const firstDayOf = (records: DayRecord[]) => records.reduce((a, r) => (!a || r.day < a ? r.day : a), '');

/**
 * Year-end projection: actual so far + the rest of the year as it went in previous
 * years, at the pace of this year against each of them so far (paceRatio, between ½ and 2). A few
 * cold days do not decide the year (#1166): under PACE_MIN_DAYS days read, the rest counts as it
 * was. Only previous years measured from 1 January count (#240): a first year started in June has
 * no winter in its « so far » and would blow the ratio up. `firstDay` defaults to the first day of
 * the records. `missed` (#1001): kWh of this year's days without a reading, in `projected` only.
 */
export function projectYear(
  records: DayRecord[],
  lastDay: string,
  firstDay = firstDayOf(records),
  missed = 0,
): { projected: number; ytd: number; basis: number } | null {
  const year = Number(lastDay.slice(0, 4));
  const md = lastDay.slice(5);
  let ytd = 0;
  const read = new Set<string>();
  const prev = new Map<number, { ytd: number; rest: number }>();
  for (const r of records) {
    const y = Number(r.day.slice(0, 4));
    if (y === year) {
      if (r.day <= lastDay) (ytd += r.kwh), read.add(r.day);
    } else if (y < year && firstDay <= `${y}-01-01`) {
      const p = prev.get(y) ?? { ytd: 0, rest: 0 };
      if (r.day.slice(5) <= md) p.ytd += r.kwh;
      else p.rest += r.kwh;
      prev.set(y, p);
    }
  }
  const usable = [...prev.values()].filter((p) => p.ytd > 0 && p.rest > 0);
  if (!usable.length) return null;
  const used = ytd + missed;
  const pace = (before: number) => (read.size < PACE_MIN_DAYS ? 1 : paceRatio(used / before));
  const rest = usable.reduce((s, p) => s + p.rest * pace(p.ytd), 0) / usable.length;
  return { projected: used + rest, ytd, basis: usable.length };
}

export type Level = 'low' | 'normal' | 'high';
export interface Verdict {
  level: Level;
  pct: number; // actual vs expected, %
  actual: number;
  expected: number;
  climate: boolean; // expected corrected by degree days
  missing?: number; // kWh the days without a reading would have used, as expected (0 or absent: none): in no figure above, needed by a projection
}

/**
 * The reference windows of verdict(): the same dates of up to four previous years, as long as the
 * data covers them from their first day (#240; older references start even earlier).
 */
export function referenceWindows(from: string, to: string, firstDay: string): { f: string; t: string }[] {
  const out: { f: string; t: string }[] = [];
  for (let k = 1; k <= 4; k++) {
    const f = minusYears(from, k);
    if (f < firstDay) break;
    out.push({ f, t: minusYears(to, k) });
  }
  return out;
}

/** room (raw id) -> its days without a reading (lostRoomDays, room-offline.ts): missing, never 0. */
export type LostDays = Map<string, Set<string>>;

/**
 * What `records` were expected to use over [from, to], after the same dates of the reference windows;
 * null when none of them has a day measured. `gone`: the days these records miss (#1000, #1001). A day
 * lost now is out of every reference, a day lost in a reference is out of that reference, whose rate
 * (per degree day for the heating, per day for the rest) is taken on the days it has. A reference with
 * less than a week (or half of a shorter period) says nothing: four days of a January made a « +82 % ».
 */
function expectedOf(records: DayRecord[], from: string, to: string, refs: { f: string; t: string; k: number }[], weather: Weather | null, gone: Set<string>, cold: (f: string, t: string) => number): { expected: number; climate: boolean; missing: number } | null {
  const lostNow = [...gone].filter((d) => d >= from && d <= to);
  const nowDays = records.filter((r) => r.day >= from && r.day <= to);
  const coldOf = (f: string, t: string, skip: Set<string>) => {
    if (!weather) return 0;
    let s = cold(f, t);
    for (const d of skip) if (d >= f && d <= t && weather.has(d)) s -= dju(weather.get(d)!);
    return s;
  };
  const sums = refs.flatMap(({ f, t, k }) => {
    const paired = new Set(lostNow.flatMap((d) => pairOf(d, k) ?? []));
    const skip = new Set([...paired, ...[...gone].filter((d) => d >= f && d <= t)]);
    const wanted = dayCount(f, t) - paired.size;
    const measured = dayCount(f, t) - skip.size;
    if (measured <= 0 || measured < Math.min(7, wanted / 2)) return [];
    const inRef = records.filter((r) => r.day >= f && r.day <= t && !skip.has(r.day));
    const heat = inRef.filter((r) => r.cat === 'heating');
    const kwh = (rs: DayRecord[]) => rs.reduce((s, r) => s + r.kwh, 0);
    const scale = wanted / measured; // 1 without a hole
    return [{ wanted, total: kwh(inRef) * scale, other: (kwh(inRef) - kwh(heat)) * scale, heat, dju: coldOf(f, t, skip) }];
  });
  if (!sums.length) return null;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const now = coldOf(from, to, new Set(lostNow));
  const withDju = sums.filter((r) => r.dju > 5);
  const lostDays = lostNow.length;
  if (!weather || !(now > 0) || !withDju.length) return { expected: mean(sums.map((r) => r.total)), climate: false, missing: lostDays * mean(sums.map((r) => r.total / r.wanted)) };
  // #841: kWh per DJU over the days with a temperature, on both sides (heatAtPerDju)
  const perDju = mean(withDju.map((r) => kwhPerDju(r.heat, weather, r.dju)));
  return { expected: heatAtPerDju(perDju, now, nowDays.filter((r) => r.cat === 'heating'), weather) + mean(withDju.map((r) => r.other)), climate: true, missing: perDju * (coldOf(from, to, new Set()) - now) + lostDays * mean(withDju.map((r) => r.other / r.wanted)) };
}

const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;

/**
 * How many days of [from, to] these records have, of how many: a day lost by a room counted, that no
 * other one read, is missing; a day without a record for another reason (a radiator switched off on
 * purpose) is not. The one count behind « trop peu de jours relevés » (verdict, Accueil, Questions).
 */
export function daysRead(records: DayRecord[], from: string, to: string, lost: LostDays): { read: number; total: number; few: boolean } {
  const total = daysBetween(from, to);
  if (!lost.size) return { read: total, total, few: false };
  const have = new Set<string>();
  const rooms = new Set<string>();
  for (const r of rawRecords(records)) if (r.room !== WOOD_ROOM) (rooms.add(r.room), r.day >= from && r.day <= to && have.add(r.day));
  const gone = new Set([...rooms].flatMap((room) => [...(lost.get(room) ?? [])].filter((d) => d >= from && d <= to && !have.has(d))));
  const read = total - gone.size;
  return { read, total, few: tooFewDays(read, total) };
}

/**
 * This period vs the same calendar period of previous years. With weather, the
 * heating part is compared at equal climate (kWh per DJU of previous years × DJU now).
 * A reference period is used only when the data covers it entirely (#240): on the first
 * anniversary of a collection started mid-month, the half month measured would make the
 * « expected » far too low. #570: the records are those measured on both sides (callers leave
 * out referenceUnmeasured, room-offline.ts). #1000, #1001: a room with days without reading (`lost`)
 * is expected on the days it has (expectedOf): a gap is neither a saving nor a rise. Null when too few
 * days were read to conclude (daysRead); a projection then reads comparedToExpected, for its `missing`.
 */
export function verdict(...a: Parameters<typeof comparedToExpected>): Verdict | null {
  const [records, from, to, , , lost] = a;
  return lost && daysRead(records, from, to, lost).few ? null : comparedToExpected(...a);
}

/** The figures of verdict(), however few days were read: for what the days without a reading used. */
export function comparedToExpected(
  records: DayRecord[],
  from: string,
  to: string,
  weather: Weather | null,
  firstDay = firstDayOf(records),
  lost: LostDays = new Map(),
): Verdict | null {
  const sum = (f: string, t: string) => records.reduce((s, r) => s + (r.day >= f && r.day <= t ? r.kwh : 0), 0);
  const actual = sum(from, to);
  const refs = referenceWindows(from, to, firstDay)
    .map((w, i) => ({ ...w, k: i + 1 }))
    .filter(({ f, t }) => sum(f, t) > 0);
  if (!refs.length || actual <= 0) return null;
  const spans = [{ f: from, t: to }, ...refs];
  const inSpan = (d: string) => spans.some((w) => d >= w.f && d <= w.t);
  const holed = new Set([...lost].filter(([, days]) => [...days].some(inSpan)).map(([room]) => room));
  // the rooms without a hole together, each of the others on its own days (one pass: five years of rooms)
  const parts = new Map<string, DayRecord[]>();
  for (const r of holed.size ? rawRecords(records) : records) {
    if (!inSpan(r.day)) continue;
    const key = holed.has(r.room) ? r.room : '';
    (parts.get(key) ?? parts.set(key, []).get(key)!).push(r);
  }
  let expected = 0;
  let missing = 0;
  // the kWh of the devices now, and those of them a reference judges: the stove's wood, never lost, is no device
  const devices = (rs: DayRecord[]) => rs.reduce((s, r) => s + (r.day >= from && r.day <= to && r.room !== WOOD_ROOM ? r.kwh : 0), 0);
  let judged = 0;
  let compared = 0;
  let climate = !!weather;
  const colds = new Map<string, number>(); // the same few windows for every room
  const cold = (f: string, t: string) => colds.get(f + t) ?? colds.set(f + t, djuBetween(weather!, f, t).dju).get(f + t)!;
  for (const [room, rs] of parts) {
    const e = expectedOf(rs, from, to, refs, weather, room ? lost.get(room)! : new Set(), cold);
    // nothing to compare this room with: it counts as expected, neither a saving nor a rise
    if (!e) {
      expected += rs.reduce((s, r) => s + (r.day >= from ? r.kwh : 0), 0);
      continue;
    }
    compared++;
    judged += devices(rs);
    expected += e.expected;
    missing += e.missing;
    climate &&= e.climate;
  }
  if (!compared || judged < devices(records) / 2) return null; // the rest counts as expected: it would pull the % to 0
  // #677: the one rule of a change in % (pctChange); null when the references have no day in common
  const p = pctChange(actual, expected);
  if (p === null) return null;
  return { level: p > 10 ? 'high' : p < -10 ? 'low' : 'normal', pct: p, actual, expected, climate, ...(missing > 0 ? { missing } : {}) };
}

// ------------------------------------------------------------------ hourly profiles
export type Hourly = Map<string, Map<string, number>>; // room -> "YYYY-MM-DDTHH" -> kWh

/** Average kWh per (weekday Monday=0, hour) over the given days; null for a weekday without any day read (never 0). */
export function weekHourGrid(hourly: Hourly, rooms: Set<string> | null, from: string, to: string): (number | null)[][] {
  const sum = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const days = new Set<string>();
  for (const [room, hours] of hourly) {
    if (rooms && !rooms.has(room)) continue;
    for (const [key, kwh] of hours) {
      const day = key.slice(0, 10);
      if (day < from || day > to) continue;
      days.add(day);
      const dow = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
      sum[dow][Number(key.slice(11, 13))] += kwh;
    }
  }
  const perDow = new Array(7).fill(0);
  for (const d of days) perDow[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]++;
  return sum.map((row, i) => row.map((v) => (perDow[i] ? v / perDow[i] : null)));
}

/** #1241: the first and last day with an hour of `rooms` in [from, to]; null without any. */
export function readSpan(hourly: Hourly, rooms: Set<string>, from: string, to: string): [string, string] | null {
  const days = [...hourly].filter(([room]) => rooms.has(room)).flatMap(([, hours]) => [...hours.keys()].map((k) => k.slice(0, 10))).filter((d) => d >= from && d <= to).sort();
  return days.length ? [days[0], days[days.length - 1]] : null;
}

/** The mean day: each weekday read counts once (the 3rd of the month has three of them, not seven); null without any. */
export function dayProfile(hourly: Hourly, rooms: Set<string>, from: string, to: string): (number | null)[] {
  const read = weekHourGrid(hourly, rooms, from, to).filter((row): row is number[] => row[0] !== null);
  return Array.from({ length: 24 }, (_, h) => (read.length ? read.reduce((s, row) => s + row[h], 0) / read.length : null));
}

// ------------------------------------------------------------------ waterfall
export function roomDeltas(records: DayRecord[], from: string, to: string): Map<string, { now: number; before: number }> {
  const fromB = minusYears(from);
  const toB = minusYears(to);
  const out = new Map<string, { now: number; before: number }>();
  for (const r of records) {
    const e = out.get(r.room) ?? { now: 0, before: 0 };
    if (r.day >= from && r.day <= to) e.now += r.kwh;
    else if (r.day >= fromB && r.day <= toB) e.before += r.kwh;
    out.set(r.room, e);
  }
  return out;
}

export { dayOfYear };

// ------------------------------------------------------------------ regulated tariff (EDF Tarif Bleu HP/HC)
/** One period of the CRE open-data file Option_HPHC.csv (prices TTC). */
export interface TrveRow {
  from: string; // YYYY-MM-DD
  to: string | null; // inclusive, null = still in force
  kva: number;
  fixedYear: number; // € per year (abonnement)
  hc: number; // €/kWh heures creuses
  hp: number; // €/kWh heures pleines
}

// The file comes from the web: a line with a day that does not exist or a value that is not a
// number is left out, never priced.
/** jj/mm/aaaa → aaaa-mm-jj, null when it is not a real day. */
function frDate(s: string | undefined): string | null {
  const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const day = m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  return isDay(day) ? day : null;
}
/** A French decimal, NaN when empty, negative or not a number. */
function frNum(s: string | undefined): number {
  const n = s?.trim() ? Number(s.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
/** DATE_DEBUT and DATE_FIN (empty = still in force), null when one of them is unreadable. */
function period(from: string | undefined, to: string | undefined): { from: string; to: string | null } | null {
  const start = frDate(from);
  const end = to ? frDate(to) : null;
  return start === null || (to && end === null) ? null : { from: start, to: end };
}

export function parseTrveCsv(text: string): TrveRow[] {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(';');
  const col = (name: string) => head.indexOf(name);
  // HP/HC files have two variable prices; single-price offers (Base) one, used for both.
  const single = col('PART_VARIABLE_TTC');
  const [iFrom, iTo, iKva, iFix, iHc, iHp] = [
    col('DATE_DEBUT'),
    col('DATE_FIN'),
    col('P_SOUSCRITE'),
    col('PART_FIXE_TTC'),
    single >= 0 ? single : col('PART_VARIABLE_HC_TTC'),
    single >= 0 ? single : col('PART_VARIABLE_HP_TTC'),
  ];
  return lines
    .slice(1)
    .map((l) => l.split(';'))
    .flatMap((c) => {
      const days = period(c[iFrom], c[iTo]);
      const row = { kva: frNum(c[iKva]), fixedYear: frNum(c[iFix]), hc: frNum(c[iHc]), hp: frNum(c[iHp]) };
      return days && Object.values(row).every(Number.isFinite) ? [{ ...days, ...row }] : [];
    })
    .sort((a, b) => (a.from < b.from ? -1 : 1));
}

export function trveAt(rows: TrveRow[], kva: number, day: string): TrveRow | null {
  let found: TrveRow | null = null;
  for (const r of rows) if (r.kva === kva && r.from <= day && (!r.to || day <= r.to)) found = r;
  return found;
}

/** Share of off-peak energy per room (from days with tariff detail), plus the overall share. */
export function offPeakShares(tariffs: TariffMap, off: 1 | 2): { perRoom: Map<string, number>; overall: number } {
  const perRoom = new Map<string, number>();
  let allOff = 0;
  let all = 0;
  for (const [room, days] of tariffs) {
    let o = 0;
    let t = 0;
    for (const v of days.values()) (o += v[off]), (t += v[0] + v[1] + v[2]);
    if (t > 0) perRoom.set(room, o / t);
    allOff += o;
    all += t;
  }
  return { perRoom, overall: all > 0 ? allOff / all : 0.3 };
}

export interface TrveCost {
  energy: number;
  estimatedKwh: number; // kWh priced with an estimated HP/HC split
}

/** Energy cost day by day at the regulated price in force that day. */
export type PriceAt = (day: string) => TrveRow | null;

export function energyCostTrve(
  records: DayRecord[],
  tariffs: TariffMap,
  rowsOrPrice: TrveRow[] | PriceAt,
  kva: number,
  off: 1 | 2,
  shares: { perRoom: Map<string, number>; overall: number },
): TrveCost {
  const priceAt: PriceAt = typeof rowsOrPrice === 'function' ? rowsOrPrice : (d) => trveAt(rowsOrPrice, kva, d);
  const on = off === 1 ? 2 : 1;
  let energy = 0;
  let estimatedKwh = 0;
  const cache = new Map<string, TrveRow | null>();
  for (const r of rawRecords(records)) {
    let p = cache.get(r.day);
    if (p === undefined) cache.set(r.day, (p = priceAt(r.day)));
    if (!p) continue;
    const t = tariffs.get(r.room)?.get(r.day);
    if (t && t[1] + t[2] > 0) {
      energy += t[off] * p.hc + (t[on] + t[0]) * p.hp;
    } else {
      const s = shares.perRoom.get(r.room) ?? shares.overall;
      energy += r.kwh * (s * p.hc + (1 - s) * p.hp);
      estimatedKwh += r.kwh;
    }
  }
  return { energy, estimatedKwh };
}

export function subscriptionTrve(rowsOrPrice: TrveRow[] | PriceAt, kva: number, from: string, to: string): number {
  const priceAt: PriceAt = typeof rowsOrPrice === 'function' ? rowsOrPrice : (d) => trveAt(rowsOrPrice, kva, d);
  let s = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const p = priceAt(d);
    if (p) s += dayShareOfYear(p.fixedYear, d);
  }
  return s;
}

// ------------------------------------------------------------------ offer comparator (Base / HP-HC / Tempo)
export interface TempoRow {
  from: string;
  to: string | null;
  kva: number;
  fixedYear: number;
  prices: Record<1 | 2 | 3, [number, number]>; // colour → [HC, HP] €/kWh
}

export function parseTempoCsv(text: string): TempoRow[] {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(';');
  const c = (n: string) => head.indexOf(n);
  return lines
    .slice(1)
    .map((l) => l.split(';'))
    .flatMap((v) => {
      const days = period(v[c('DATE_DEBUT')], v[c('DATE_FIN')]);
      // A colour whose column the file does not have is worth 0; a column it has must be readable.
      const price = (n: string) => (c(n) < 0 ? 0 : frNum(v[c(n)]));
      const pair = (colour: string): [number, number] => [price(`PART_VARIABLE_HC${colour}_TTC`), price(`PART_VARIABLE_HP${colour}_TTC`)];
      const kva = frNum(v[c('P_SOUSCRITE')]);
      const fixedYear = frNum(v[c('PART_FIXE_TTC')]);
      const prices: TempoRow['prices'] = { 1: pair('Bleu'), 2: pair('Blanc'), 3: pair('Rouge') };
      const numbers = [kva, fixedYear, ...Object.values(prices).flat()];
      return days && c('PART_VARIABLE_HPRouge_TTC') >= 0 && numbers.every(Number.isFinite) ? [{ ...days, kva, fixedYear, prices }] : [];
    })
    .sort((a, b) => (a.from < b.from ? -1 : 1));
}

function rowAt<T extends { from: string; to: string | null; kva: number }>(rows: T[], kva: number, day: string): T | null {
  let found: T | null = null;
  for (const r of rows) if (r.kva === kva && r.from <= day && (!r.to || day <= r.to)) found = r;
  return found;
}

/** Energy of one day split into off-peak / peak kWh. */
export interface DaySplit {
  day: string;
  hc: number;
  hp: number;
}

/**
 * Daily HC/HP split. Intuis rooms: measured tariff columns, or the room's measured
 * share. Rest of the home (Linky total minus Intuis): assumed flat over 24 h, i.e. 8
 * off-peak hours out of 24.
 */
export function daySplits(
  records: DayRecord[],
  tariffs: TariffMap,
  off: 1 | 2,
  shares: { perRoom: Map<string, number>; overall: number },
  linky: Map<string, number> | null,
): DaySplit[] {
  const on = off === 1 ? 2 : 1;
  const byDay = new Map<string, { hc: number; hp: number; total: number }>();
  for (const r of rawRecords(records)) {
    const e = byDay.get(r.day) ?? { hc: 0, hp: 0, total: 0 };
    const t = tariffs.get(r.room)?.get(r.day);
    if (t && t[1] + t[2] > 0) (e.hc += t[off]), (e.hp += t[on] + t[0]);
    else {
      const s = shares.perRoom.get(r.room) ?? shares.overall;
      (e.hc += r.kwh * s), (e.hp += r.kwh * (1 - s));
    }
    e.total += r.kwh;
    byDay.set(r.day, e);
  }
  const days = linky ? [...linky.keys()] : [...byDay.keys()];
  return days.sort().map((day) => {
    const e = byDay.get(day) ?? { hc: 0, hp: 0, total: 0 };
    const meter = linky ? (linky.get(day) ?? 0) : e.total;
    // the meter is what is billed: the rooms read above it are brought down to it, never added to it
    const k = e.total > meter ? meter / e.total : 1;
    const rest = Math.max(0, meter - e.total);
    return { day, hc: e.hc * k + rest / 3, hp: e.hp * k + (rest * 2) / 3 };
  });
}

export interface OfferCost {
  energy: number;
  subscription: number;
  days: number; // days actually priced
}

/** #1035: above this power (kVA) EDF's regulated Base tariff is not offered. */
export const BASE_MAX_KVA = 15;
export const NO_BASE_TEXT = `Base n’est pas comparée : ce tarif n’est pas proposé au-delà de ${BASE_MAX_KVA} kVA.`;

const OFFER_KEYS = ['base', 'hphc', 'tempo'] as const;
/** The offers that compareOffers priced: an offer left out has zero days, never a total of 0 €. */
export const comparedOffers = (costs: Record<(typeof OFFER_KEYS)[number], OfferCost>) => OFFER_KEYS.filter((k) => costs[k].days > 0);

export function compareOffers(
  splits: DaySplit[],
  kvaAt: (day: string) => number,
  base: TrveRow[],
  hphc: TrveRow[],
  tempo: TempoRow[],
  tempoDays: Map<string, number>,
): Record<'base' | 'hphc' | 'tempo', OfferCost> {
  const out = {
    base: { energy: 0, subscription: 0, days: 0 },
    hphc: { energy: 0, subscription: 0, days: 0 },
    tempo: { energy: 0, subscription: 0, days: 0 },
  };
  for (const s of splits) {
    const kva = kvaAt(s.day);
    const b = rowAt(base, kva, s.day);
    const h = rowAt(hphc, kva, s.day);
    const t = rowAt(tempo, kva, s.day);
    const colour = tempoDays.get(s.day) as 1 | 2 | 3 | undefined;
    // Only days where every offer proposed at this power can be priced, so totals stay comparable.
    // #1035: above 15 kVA without a Base grid, the other two are compared without it.
    const baseOffered = kva <= BASE_MAX_KVA || base.some((r) => r.kva === kva);
    if ((baseOffered && !b) || !h || !t || !colour) continue;
    if (b) {
      out.base.energy += (s.hc + s.hp) * b.hp;
      out.base.subscription += dayShareOfYear(b.fixedYear, s.day);
      out.base.days++;
    }
    out.hphc.energy += s.hc * h.hc + s.hp * h.hp;
    out.hphc.subscription += dayShareOfYear(h.fixedYear, s.day);
    const [thc, thp] = t.prices[colour];
    out.tempo.energy += s.hc * thc + s.hp * thp;
    out.tempo.subscription += dayShareOfYear(t.fixedYear, s.day);
    out.hphc.days++, out.tempo.days++;
  }
  // a Base total over fewer days than the two others would look cheaper than it is
  if (out.base.days < out.hphc.days) out.base = { energy: 0, subscription: 0, days: 0 };
  return out;
}

/** The days that the comparison of the regulated offers counts (`price`: compareOffers above), and no other. */
export const comparableDays = (days: DaySplit[], price: (one: DaySplit[]) => { hphc: { days: number } }): DaySplit[] => days.filter((d) => price([d]).hphc.days > 0);

// ------------------------------------------------------------------ anomalies (deterministic, S-4.8)
export interface Anomaly {
  day: string;
  kwh: number;
  expected: number;
  z: number; // residual / σ of the season
}

/**
 * Heating days far from the season's energy signature (|residual| > 2σ and > 3 kWh).
 * `exclude`: days not fully measured (lost or estimated, S-1.10), left out of the fit and the list.
 */
export function anomalies(records: DayRecord[], weather: Weather, exclude: Set<string> = new Set()): Anomaly[] {
  const out: Anomaly[] = [];
  for (const { fit, heating } of judgedSeasons(records, weather, exclude)) {
    const res = heating.map(([t, k]) => k - (fit.slope * t + fit.intercept));
    const sigma = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / Math.max(1, res.length - 2));
    heating.forEach(([t, k, day], i) => {
      const r = res[i];
      if (Math.abs(r) > 2 * sigma && Math.abs(r) > 3) out.push({ day, kwh: k, expected: fit.slope * t + fit.intercept, z: r / sigma });
    });
  }
  return out.sort((a, b) => (a.day < b.day ? 1 : -1));
}

/**
 * #782 (L1): what the screens and the note of the day say of an unusual day. The fit can expect less
 * than nothing on a mild day: the expected is shown at 0 at least, and the gap is taken against that
 * same bounded figure (« 4 kWh pour 0 attendu, +4 », never « +5,5 »). collector/unusual.py
 * `shown_expected` / `shown_gap`, held to the same cases (`shown_gaps` of unusual-days.json).
 */
export const shownExpected = (a: { expected: number }): number => Math.max(0, a.expected);
export const shownGap = (a: { kwh: number; expected: number }): number => a.kwh - shownExpected(a);

/** #725: a room's day against its own signature. */
export interface RoomGap {
  room: string;
  kwh: number;
  expected: number;
}

/**
 * #725: how far each heating room was from its own signature on `day` (the season's fit of that room
 * alone, same heating days as `anomalies`), the furthest first. The alert of the collector names no
 * room: this is where the app says which one. Rooms without a signature (fewer than 10 heating days)
 * are left out; `exclude`: the days not judged.
 */
export function roomGaps(records: DayRecord[], weather: Weather, day: string, exclude: Set<string> = new Set()): RoomGap[] {
  const t0 = weather.get(day)?.[2];
  if (t0 === undefined) return [];
  const season = seasonOf(day);
  const pts = new Map<string, [number, number][]>();
  const onDay = new Map<string, number>();
  for (const r of rawRecords(records)) {
    if (r.cat !== 'heating' || exclude.has(r.day) || seasonOf(r.day) !== season) continue;
    const t = weather.get(r.day)?.[2];
    if (t === undefined) continue;
    if (!pts.has(r.room)) pts.set(r.room, []);
    pts.get(r.room)!.push([t, r.kwh]);
    if (r.day === day) onDay.set(r.room, (onDay.get(r.room) ?? 0) + r.kwh);
  }
  const out: RoomGap[] = [];
  for (const [room, p] of pts) {
    const fit = linearFit(p.filter(([t, k]) => t < 15 && k > 0.2));
    if (fit) out.push({ room, kwh: onDay.get(room) ?? 0, expected: Math.max(0, fit.slope * t0 + fit.intercept) });
  }
  return out.sort((a, b) => Math.abs(b.kwh - b.expected) - Math.abs(a.kwh - a.expected));
}

/** Days above a threshold, per module, over [from, to] (S-3.6). */
export function daysAbove(daily: Record<string, (number | null)[]>, col: number, threshold: number, from: string, to: string): number {
  let n = 0;
  for (const [d, v] of Object.entries(daily)) if (d >= from && d <= to && (v[col] ?? -Infinity) > threshold) n++;
  return n;
}

// ------------------------------------------------------------------ subscribed power inferred from Linky (S-2.8)
export const KVA_STEPS = [3, 6, 9, 12, 15, 18, 24, 30, 36];

export interface KvaChange {
  from: number; // kVA before
  to: number; // smallest standard power compatible with what was drawn after
  firstOver: string; // first day the max power exceeded `from`: the change happened on or before it
  lastWithin: string | null; // last day before that one with data (change happened after it, if the old power was really `from`)
}

/**
 * The Linky meter cuts at the subscribed power (plus a small tolerance), so the first
 * day the daily max power exceeds the declared power bounds the date of an upgrade.
 * Returns null when the data never exceeds `declared`.
 */
export function inferKvaChange(pmax: Map<string, number>, declared: number, tolerance = 0.3): KvaChange | null {
  const days = [...pmax.keys()].sort();
  const first = days.find((d) => pmax.get(d)! > declared + tolerance);
  if (!first) return null;
  const after = days.filter((d) => d >= first).map((d) => pmax.get(d)!);
  const peak = Math.max(...after);
  const to = KVA_STEPS.find((k) => k >= peak - tolerance) ?? 36;
  const before = days.filter((d) => d < first);
  return { from: declared, to, firstOver: first, lastWithin: before.length ? before[before.length - 1] : null };
}
