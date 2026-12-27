// #804: how fast each room cools once its radiator stops, from the half hours of room30
// (collector/room30.py): « the north bedroom loses twice as fast as the living room ». Pure
// functions, no DOM: unit-tested in cooling.test.ts on series built from a known time constant.
//
// The model is the simplest one: a room alone loses heat in proportion to its gap with outdoors,
// dT/dt = -k (T - outdoors). k (per hour) is 1 / the time constant; 10 k is what the room loses in
// one hour when it is 10 °C warmer than outdoors. One k per night, then the median of the nights
// (D154, D155). What the model does not see is written for the reader in the card (views/cooling.ts):
// the heat of the rooms next door, the sun, an unheated room on the other side of the wall.
import { addDays } from './aggregate';
import type { Weather } from './analysis';
import { localMidnight } from './curve';
import { type Day30, type Room30, SHARP_FALL, SLOTS, unpack } from './room30';


/** D154: the nights read, 21 h → 7 h local (no sun on the room, even in March and October). */
export const NIGHT_FROM = 42;
export const NIGHT_TO = 14;
/** D154: hours of measure a night needs, after the first hour without heating (not read). */
export const MIN_HOURS = 3;
/** D154: half hours not read after the radiator stops: it is still hot under its own probe. */
export const SKIP_SLOTS = 2;
/** D154: under this gap with outdoors (°C, mean of the night) a night says too little. */
export const MIN_GAP = 5;
/** Wh per half hour under which a radiator is not heating (its electronics). */
export const IDLE_WH = 2;
/** °C gained without the radiator, within the night: another source of heat (stove, next room). */
export const WARMING = 0.5;
/** D155: nights a room needs before a figure is shown. */
export const MIN_NIGHTS = 10;
/** D155: (third quartile - first quartile) / median of the nights above which the figure is « uncertain ». */
export const MAX_SPREAD = 0.5;

export type SkipReason = 'short' | 'window' | 'warming' | 'mild' | 'outdoor';
export interface Night {
  night: string; // the day of its evening
  k: number; // per hour
  hours: number; // real hours of measure
  gap: number; // mean °C above outdoors
}
export interface CoolingOpts {
  from?: string; // first and last night read (days of their evenings)
  to?: string;
  minNights?: number;
  /** Hours added to a day by a clock change (+1 in autumn, -1 in spring, else 0). */
  shift?: (day: string) => number;
}
export interface RoomCooling {
  room: string;
  nights: Night[];
  skipped: Record<SkipReason, number>;
  /** Median of the nights, per hour; null when there are too few nights. */
  k: number | null;
  /** First and third quartiles of the nights: half of them fall in between. */
  low: number | null;
  high: number | null;
  verdict: 'ok' | 'uncertain' | 'few';
}

/** °C lost per hour when the room is 10 °C warmer than outdoors. */
export const lossAt10 = (k: number) => 10 * k;
/** Time constant, in hours: the time to lose 63 % of the gap with outdoors. */
export const timeConstant = (k: number) => 1 / k;

/** Hours a clock change adds to `day` in `tz` (+1 the last Sunday of October in Paris, -1 in March). */
export function clockShift(day: string, tz: string): number {
  return Math.round((localMidnight(tz, addDays(day, 1)) - localMidnight(tz, day)) / 3600000) - 24;
}

/**
 * Outdoor temperature of the night that starts on the evening of `night`, from the daily figures
 * the app has (no hourly weather): the mean of that day and the minimum of the next morning, halved.
 * The same for every room: an error on it moves all the figures together, not their order.
 */
export function nightOutdoor(weather: Weather | null): (night: string) => number | null {
  return (night) => {
    const a = weather?.get(night);
    const b = weather?.get(addDays(night, 1));
    return a && b ? (a[2] + b[0]) / 2 : null;
  };
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const median = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);

interface Point {
  day: string;
  slot: number;
  t: number; // °C
  h: number; // real hours on the room's own clock (the clock changes counted)
}

/** A stretch without heating: the real hour it started at, and its half hours (`h`: the hour each one ends at). */
interface Run {
  since: number;
  points: Point[];
}

const inNight = (slot: number) => slot >= NIGHT_FROM || slot < NIGHT_TO;
const nightOf = (p: { day: string; slot: number }) => (p.slot >= NIGHT_FROM ? p.day : addDays(p.day, -1));

/**
 * The runs without heating of one room: each starts right after a half hour that heated (a room
 * that is never heated is not measured: nothing says it is not just following its neighbours) and
 * ends at the first half hour that heats again or is missing. Hours are real ones: on the autumn
 * clock change 02:00 and 02:30 hold two half hours each (collector/room30.py merges them), on the
 * spring one they do not exist and their absence does not end a run.
 */
function runs(days: Map<string, Day30>, shift: (day: string) => number): Run[] {
  const out: Run[] = [];
  let run: Run | null = null;
  let heated = false; // the half hour before heated
  let prev = '';
  let h = 0;
  const close = () => {
    if (run?.points.length) out.push(run);
    run = null;
  };
  for (const day of [...days.keys()].sort()) {
    if (prev && addDays(prev, 1) !== day) {
      close(); // a missing day
      heated = false;
    }
    prev = day;
    const cols = days.get(day)!;
    const hp = unpack(cols[0]);
    const hc = unpack(cols[1]);
    const temp = unpack(cols[2]);
    const change = shift(day);
    for (let i = 0; i < SLOTS; i++) {
      const changing = change !== 0 && (i === 4 || i === 5);
      if (changing && change < 0) continue; // spring: this half hour does not exist
      const real = changing ? 2 : 1; // autumn: two real half hours merged in one (energy added)
      const from = h;
      h += real / 2;
      const wh = hp[i] === null && hc[i] === null ? null : (hp[i] ?? 0) + (hc[i] ?? 0);
      const t = temp[i];
      if (wh === null || t === null) {
        close();
        heated = false;
        continue;
      }
      if (wh > IDLE_WH * real) {
        close();
        heated = true;
        continue;
      }
      if (heated) run = { since: from, points: [] };
      heated = false;
      run?.points.push({ day, slot: i, t, h });
    }
  }
  close();
  return out;
}

/** k of one stretch: the median, over the pairs of points an hour apart or more, of fall / ∫ (T - outdoors) dt. */
function fit(points: Point[], outdoors: number): number {
  const area = [0]; // ∫ (T - outdoors) dt up to each point (trapezes), in °C·h
  for (let i = 1; i < points.length; i++) area.push(area[i - 1] + (((points[i].t + points[i - 1].t) / 2 - outdoors) * (points[i].h - points[i - 1].h)));
  const ks: number[] = [];
  for (let i = 0; i < points.length; i++)
    for (let j = i + 2; j < points.length; j++) {
      const a = area[j] - area[i];
      if (a > 0) ks.push((points[i].t - points[j].t) / a);
    }
  return median(ks);
}

/** The nights of one room that can be read, with their k, and how many were left out and why. */
export function coolingNights(days: Map<string, Day30>, outdoor: (night: string) => number | null, opts: CoolingOpts = {}): { nights: Night[]; skipped: Record<SkipReason, number> } {
  const skipped: Record<SkipReason, number> = { short: 0, window: 0, warming: 0, mild: 0, outdoor: 0 };
  const best = new Map<string, Night>();
  const left = new Map<string, SkipReason>();
  for (const { since, points: run } of runs(days, opts.shift ?? (() => 0))) {
    // the first night the run meets, once its first hour is passed
    const start = run.findIndex((p) => p.h - since > SKIP_SLOTS / 2 + 0.25 && inNight(p.slot));
    if (start < 0) continue;
    const night = nightOf(run[start]);
    if (night < (opts.from ?? '') || night > (opts.to ?? '9999')) continue;
    let end = start;
    while (end + 1 < run.length && inNight(run[end + 1].slot)) end++; // a run has no hole: the next half hour out of the night ends it
    const points = run.slice(start, end + 1);
    const hours = points[points.length - 1].h - points[0].h;
    const skip = (why: SkipReason) => left.set(night, why);
    if (hours < MIN_HOURS) {
      skip('short');
      continue;
    }
    let low = points[0].t;
    let warming = false;
    let window = false;
    points.forEach((p, i) => {
      if (p.t - low >= WARMING) warming = true;
      low = Math.min(low, p.t);
      for (const q of [points[i - 1], points[i - 2]]) if (q && p.h - q.h <= 1 && q.t - p.t >= SHARP_FALL) window = true;
    });
    if (window) {
      skip('window');
      continue;
    }
    if (warming) {
      skip('warming');
      continue;
    }
    const out = outdoor(night);
    if (out === null) {
      skip('outdoor');
      continue;
    }
    const gap = points.reduce((s, p) => s + p.t, 0) / points.length - out;
    if (gap < MIN_GAP) {
      skip('mild');
      continue;
    }
    const found = { night, k: fit(points, out), hours, gap };
    if (!best.has(night) || best.get(night)!.hours < hours) best.set(night, found); // two stretches in one night: the longer
  }
  for (const [night, why] of left) if (!best.has(night)) skipped[why]++;
  return { nights: [...best.values()].sort((a, b) => (a.night < b.night ? -1 : 1)), skipped };
}

/** The figure of one room: the median of its nights, or none when there are too few (never a fragile one). */
export function roomCooling(room: string, days: Map<string, Day30>, outdoor: (night: string) => number | null, opts: CoolingOpts = {}): RoomCooling {
  const { nights, skipped } = coolingNights(days, outdoor, opts);
  if (nights.length < (opts.minNights ?? MIN_NIGHTS)) return { room, nights, skipped, k: null, low: null, high: null, verdict: 'few' };
  const ks = nights.map((n) => n.k).sort((a, b) => a - b);
  const k = quantile(ks, 0.5);
  const low = quantile(ks, 0.25);
  const high = quantile(ks, 0.75);
  return { room, nights, skipped, k, low, high, verdict: k > 0 && (high - low) / k <= MAX_SPREAD ? 'ok' : 'uncertain' };
}

/** Every room, from the one that loses heat the fastest to the slowest; those without a figure last. */
export function coolingByRoom(r30: Room30, outdoor: (night: string) => number | null, opts: CoolingOpts = {}): RoomCooling[] {
  return [...r30]
    .map(([room, days]) => roomCooling(room, days, outdoor, opts))
    .sort((a, b) => (a.k === null ? 1 : 0) - (b.k === null ? 1 : 0) || (b.k ?? 0) - (a.k ?? 0) || (a.room < b.room ? -1 : 1));
}
