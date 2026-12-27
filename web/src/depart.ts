// « Je pars quelques jours »: what an absence to come saves, before leaving. Pure rules: the slope of
// the season's energy signature, the weather of the same dates in the past years, and the losses of
// a common water tank. Everything here is an estimate, given as a range.
import { addDays, minusYears } from './aggregate';
import type { Fit, Weather } from './analysis';

/** The temperatures one leaves (°C): frost protection, then a home easier to warm up again. */
export const LEFT_TEMPS = [7, 12, 14, 16, 17] as const;
export const DEFAULT_LEFT = 16;
/** Without a setpoint in the data: what the regulation asks of an occupied room. */
export const DEFAULT_USUAL = 19;
/** Longest absence simulated (days). */
export const MAX_AWAY = 120;
/** Past years whose weather is read, at most. */
const YEARS = 10;
/** A past year counts when nearly all its days have a temperature. */
const MIN_COVER = 0.8;
/** Days that save nothing: the walls cool down slowly, and what they lost is given back on return. */
export const LOST_DAYS = 1;

/** Nights away between two days, or null when the dates cannot be used. */
export function nightsAway(from: string, to: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  return Number.isFinite(n) && n >= 1 && n <= MAX_AWAY ? n : null;
}

/** Daily mean temperatures of the same dates in the past years, the most recent year first. */
export function pastWeather(weather: Weather, from: string, nights: number): number[][] {
  const out: number[][] = [];
  for (let y = 1; y <= YEARS; y++) {
    const start = minusYears(from, y);
    const t: number[] = [];
    for (let i = 0; i < nights; i++) {
      const w = weather.get(addDays(start, i));
      if (w) t.push(w[2]);
    }
    if (t.length >= nights * MIN_COVER && t.length) out.push(t);
  }
  return out;
}

export interface HeatSaved {
  /** kWh saved: the mean of the past years, then the mildest and the coldest of them. */
  kwh: number;
  low: number;
  high: number;
  years: number;
  /** Mean outdoor temperature of those dates. */
  temp: number;
}

/**
 * Heating saved by leaving `left` °C in place of `usual` over `nights`: the balance temperature of
 * the signature goes down by as much (the rule of simulateSetpoint), on the weather of each past year.
 */
export function heatSaved(past: number[][], fit: Pick<Fit, 'slope' | 'balance'>, usual: number, left: number, nights: number): HeatSaved | null {
  if (!past.length || fit.balance === null || fit.slope >= 0) return null;
  const drop = Math.max(0, usual - left);
  const balance = fit.balance;
  const part = Math.max(0, nights - LOST_DAYS);
  const each = past.map((t) => (t.reduce((s, x) => s - fit.slope * (Math.max(0, balance - x) - Math.max(0, balance - drop - x)), 0) / t.length) * part);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return { kwh: mean(each), low: Math.min(...each), high: Math.max(...each), years: past.length, temp: mean(past.map(mean)) };
}

/** A 200 l tank kept at 60 °C: what it loses a day, and what warms it up again from cold (kWh). */
export const TANK_LOSS_DAY = 1.5;
export const TANK_HEAT = 9.3;

/**
 * kWh saved by cutting the water heater: with nobody drawing hot water, only the losses of the tank
 * are avoided, less the heat it gave up while cooling, which the return pays back.
 */
export function tankSaved(nights: number): number {
  return Math.max(0, TANK_LOSS_DAY * nights - TANK_HEAT * (1 - Math.exp((-nights * TANK_LOSS_DAY) / TANK_HEAT)));
}

/** The temperature asked of the rooms while the home is lived in: the mean of the setpoints over the days of [from, to] that `heated` keeps (in summer they are left low). */
export function usualSetpoint(temps: Map<string, Map<string, [number, number | null]>>, rooms: Set<string>, from: string, to: string, heated: (day: string) => boolean): number | null {
  let s = 0;
  let n = 0;
  for (const [room, days] of temps) {
    if (!rooms.has(room)) continue;
    for (const [d, [, asked]] of days) if (d >= from && d <= to && asked !== null && heated(d)) (s += asked), n++;
  }
  return n >= 30 ? s / n : null;
}
