// S-2.14: electric-vehicle charging simulation. Pure functions, no DOM, no app state.
// The charge of each day starts at the same local time, at constant power, until the daily
// energy is delivered (it may run past midnight). The off-peak hours are the shared ones of
// offpeak.ts (#428): read in the half hours, else typed, else 22 h → 6 h stated as an assumption.
// #441: dated: each day of the year compared is charged with the ranges in force that day.
import { BASE_MAX_KVA, type DaySplit } from './analysis';
import { type Curve, SLOTS, watts } from './curve';
import { FALLBACK_RANGES, type OffPeak, periodOfDay, slotShares } from './offpeak';

export interface EvInput {
  kwhWeek: number; // energy taken from the grid per week (charging losses included)
  powerKw: number; // charging power
  startHour: number; // 0..23, local time
}

/** Default inputs of the simulation. */
export const EV_DEFAULT: EvInput = { kwhWeek: 40, powerKw: 7.4, startHour: 22 };

/** #359: inputs read back from this device, each field bounded (anything else: its default). */
export function parseEvInput(raw: unknown, powers: readonly number[]): EvInput {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof EvInput, unknown>>;
  // a number or a numeric string only: Number() of an object with an own `toString` throws
  const kwh = typeof o.kwhWeek === 'number' ? o.kwhWeek : typeof o.kwhWeek === 'string' ? Number(o.kwhWeek) : NaN;
  const start = o.startHour;
  return {
    kwhWeek: kwh > 0 && kwh <= 500 ? kwh : EV_DEFAULT.kwhWeek,
    powerKw: powers.includes(o.powerKw as number) ? (o.powerKw as number) : EV_DEFAULT.powerKw,
    startHour: typeof start === 'number' && Number.isInteger(start) && start >= 0 && start < 24 ? start : EV_DEFAULT.startHour,
  };
}

/** #1241: the limit the charge is compared with, and the day its power is read on (the last of the curve, not today). */
export const peakLimit = (kva: number, simulated: boolean, on: string) => (simulated ? `puissance simulée (${kva} kVA)` : `puissance souscrite (${kva} kVA au ${on})`);

/** The charging powers offered (kW). */
export const EV_POWERS = [2.3, 3.7, 7.4, 11] as const;

export interface EvPlan {
  kwhDay: number;
  hc: number; // kWh per day in off-peak hours
  hp: number; // kWh per day in peak hours
  hours: number; // charging duration per day
  /** Average W per local "HH:MM" slot: `same` for the day the charge starts, `next` for what runs past midnight. */
  same: number[];
  next: number[];
}

/**
 * Daily charge, half hour by half hour. `offPeak`: share (0..1) of each half hour that is
 * off-peak (offpeak.ts); a half hour cut by a bound counts pro rata of its minutes.
 */
export function evPlan({ kwhWeek, powerKw, startHour }: EvInput, offPeak: readonly number[] = slotShares(FALLBACK_RANGES)): EvPlan | null {
  if (!(kwhWeek > 0) || !(powerKw > 0)) return null;
  const kwhDay = kwhWeek / 7;
  const same = new Array(48).fill(0);
  const next = new Array(48).fill(0);
  let left = kwhDay;
  let hc = 0;
  let hp = 0;
  // 96 half hours at most: beyond, the car would never be full (stated as « recharge impossible »).
  for (let i = 0; i < 96 && left > 1e-9; i++) {
    const abs = startHour * 2 + i;
    const slot = abs % 48;
    const kwh = Math.min(left, powerKw / 2);
    left -= kwh;
    (abs < 48 ? same : next)[slot] += kwh * 2000; // kWh over 30 min -> W
    const f = offPeak[slot] ?? 0;
    hc += kwh * f;
    hp += kwh * (1 - f);
  }
  if (left > 1e-9) return null;
  return { kwhDay, hc, hp, hours: kwhDay / powerKw, same, next };
}

/**
 * #441: the plan of each day, with the off-peak ranges in force that day (one plan per period).
 * Null as evPlan (the charge never ends: it does not depend on the ranges).
 */
export function evPlanOn(input: EvInput, o: OffPeak): ((day: string) => EvPlan) | null {
  const now = evPlan(input, o.share);
  if (!now) return null;
  // #797: the period of the day, season included (one plan per period met)
  const plans = new Map<object, EvPlan>();
  return (day) => {
    const p = periodOfDay(o, day);
    if (!p) return now;
    return plans.get(p) ?? plans.set(p, evPlan(input, p.share) ?? now).get(p)!;
  };
}

/**
 * The same days with the charge added (each day carries the charge started that evening). #441:
 * `plan` may give the plan of each day (evPlanOn), the ranges changing in time.
 */
export function addCharge(splits: DaySplit[], plan: EvPlan | ((day: string) => EvPlan)): DaySplit[] {
  return splits.map((s) => {
    const p = typeof plan === 'function' ? plan(s.day) : plan;
    return { day: s.day, hc: s.hc + p.hc, hp: s.hp + p.hp };
  });
}

/** Priced days before two offers are compared: a few winter days do not say which one costs less in a year. */
export const MIN_OFFER_DAYS = 30;

/** #946: why no day can be priced at this power: the offers the regulated tariffs do not have there. */
export function noOffersText(kva: number, base: readonly { kva: number }[], hphc: readonly { kva: number }[], tempo: readonly { kva: number }[], read = 365): string {
  const none = (
    [
      ['Base', base],
      ['Heures creuses', hphc],
      ['Tempo', tempo],
    ] as const
  )
    // #1035: Base missing above 15 kVA prevents nothing: the two others are compared without it
    .filter(([name, rows]) => !(name === 'Base' && kva > BASE_MAX_KVA) && !rows.some((r) => r.kva === kva))
    .map(([name]) => name);
  // the tariffs exist: with a few days of readings, another power changes nothing
  if (!none.length && read < MIN_OFFER_DAYS) return `Pas encore de comparaison : ${read} jour${read > 1 ? 's' : ''} de relevés, il en faut au moins ${MIN_OFFER_DAYS}.`;
  if (!none.length) return 'Pas assez de jours chiffrables sur les 12 derniers mois (tarifs ou couleurs Tempo manquants).';
  return `Comparaison impossible à ${kva} kVA : aucun tarif réglementé ${none.join(' ni ')} à cette puissance.`;
}

export interface PeakResult {
  slots: number; // half hours above the subscribed power once the charge is added
  days: number; // days with at least one such half hour
  slotsBefore: number; // same count without the charge
  maxW: number; // highest half hour with the charge
  maxKey: string | null;
  maxBeforeW: number;
  covered: number; // half hours of the curve examined
}

/**
 * Half hours of the Linky curve, over [from, to], whose average power plus the charge exceeds
 * the subscribed power (kVA taken as kW: cos φ ≈ 1, a simplification stated in the card).
 */
export function chargePeaks(curve: Curve, tz: string, from: string, to: string, plan: EvPlan, kvaAt: (day: string) => number): PeakResult {
  const out: PeakResult = { slots: 0, days: 0, slotsBefore: 0, maxW: 0, maxKey: null, maxBeforeW: 0, covered: 0 };
  const days = new Set<string>();
  for (const [key, wh] of curve) {
    const day = key.slice(0, 10);
    if (day < from || day > to) continue;
    const slot = SLOTS.indexOf(key.slice(11, 16));
    if (slot < 0) continue;
    out.covered++;
    const base = watts(tz, key, wh);
    // the charge started this evening, and the end of yesterday's (past midnight): every day charges
    const ev = plan.same[slot] + plan.next[slot];
    const limit = kvaAt(day) * 1000;
    const w = base + ev;
    if (base > limit) out.slotsBefore++;
    if (w > limit) {
      out.slots++;
      days.add(day);
    }
    if (w > out.maxW) (out.maxW = w), (out.maxKey = key);
    if (base > out.maxBeforeW) out.maxBeforeW = base;
  }
  out.days = days.size;
  return out;
}

/** kWh per week for a yearly distance, a consumption per 100 km and a charging efficiency. */
export function kwhPerWeek(kmYear: number, kwhPer100: number, efficiency = 0.9): number {
  return (kmYear * kwhPer100) / 100 / efficiency / 52;
}

/** Yearly distance matching a weekly energy (inverse of kwhPerWeek). */
export function kmPerYear(kwhWeek: number, kwhPer100: number, efficiency = 0.9): number {
  return (kwhWeek * 52 * efficiency * 100) / kwhPer100;
}
