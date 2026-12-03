// #724: the drift of the home's standby (talon de nuit Linky). The talon of each of the last
// TALON_DERIVE_NUITS nights against the talon of the TALON_REF_JOURS days before them; « en hausse »
// when every one of those nights is at least TALON_DERIVE_W above (one noisy night says nothing).
//
// One rule with the collector (collector/standby.py `drift`, which opens the issue « 📈 Consommation
// de veille en hausse »): Python and TypeScript cannot share a function, so both sides are held to the
// same cases, __fixtures__/standby-drift.json (standby-drift.test.ts, tests/test_veille_en_hausse.py,
// AGENTS.md §5), thresholds included.
import { type Curve, type Measured, talon } from './curve';

// D111, in place and to be confirmed (docs/bmad/decisions.md): +40 W on 5 nights in a row, against the
// 30 days before them, which must hold at least 20 measured nights.
export const TALON_DERIVE_W = 40;
export const TALON_DERIVE_NUITS = 5;
export const TALON_REF_JOURS = 30;
export const TALON_REF_MIN_NUITS = 20;

export interface StandbyDrift {
  last: string; // last night judged
  nights: [string, number][]; // the last nights and their talon (W)
  reference: number; // talon of the days before them (W)
  ref_nights: number; // measured nights in the reference
  excess: number; // mean of the nights minus the reference (W)
  drifting: boolean;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * The standby of the last nights against the days before them; null when it cannot be judged: no
 * curve, a night missing among the last ones, a radiator measured in the window but silent in the last
 * nights, or fewer than TALON_REF_MIN_NUITS nights of reference.
 * With `minus` (radiators and water heater, hourly), the nights end with its last day.
 */
export function standbyDrift(curve: Curve, tz: string, minus?: Measured): StandbyDrift | null {
  if (!curve.size) return null;
  const m = minus?.byHour.size ? minus : undefined;
  let last = '';
  for (const k of curve.keys()) if (k.slice(0, 10) > last) last = k.slice(0, 10);
  if (m && m.last < last) last = m.last;
  const firstNight = addDays(last, 1 - TALON_DERIVE_NUITS);
  const refFirst = addDays(firstNight, -TALON_REF_JOURS);
  // A radiator measured in the window that falls silent before the last nights (out of reach, its
  // module unplugged) still heats: its watts would read as standby. Not judged until it speaks again or
  // leaves the window (the « pièce hors ligne » alert says it, web/src/room-offline.ts).
  if (m && [...m.lastByRoom.values()].some((d) => d >= refFirst && d < firstNight)) return null;
  const refLast = addDays(firstNight, -1);
  const window: Curve = new Map();
  for (const [k, v] of curve) if (k.slice(0, 10) >= refFirst && k.slice(0, 10) <= last) window.set(k, v);
  const nights: [string, number][] = [];
  for (let i = 0; i < TALON_DERIVE_NUITS; i++) {
    const day = addDays(firstNight, i);
    const t = talon(window, tz, day, day, m);
    if (!t) return null;
    nights.push([day, t.watts]);
  }
  const ref = talon(window, tz, refFirst, refLast, m);
  let refNights = 0;
  for (let i = 0; i < TALON_REF_JOURS; i++) if (talon(window, tz, addDays(refFirst, i), addDays(refFirst, i), m)) refNights++;
  if (!ref || refNights < TALON_REF_MIN_NUITS) return null;
  const mean = nights.reduce((a, [, w]) => a + w, 0) / nights.length;
  return {
    last,
    nights,
    reference: ref.watts,
    ref_nights: refNights,
    excess: mean - ref.watts,
    drifting: nights.every(([, w]) => w >= ref.watts + TALON_DERIVE_W),
  };
}
