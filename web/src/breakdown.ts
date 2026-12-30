// S-4.12 / S-1.17: what the "other usages" of the Linky meter are made of. Pure, no DOM.
//
// rest = Linky − heating − water heater (same days). It is split into
// - plugs measured by Shelly smart plugs (daily kWh from the collector, shelly.enc.json) and,
//   #702, by Meross smart plugs (meross.enc.json, the « Électroménager » usage, D105 b);
// - appliances declared by hand (name, W, hours per day);
// - the standby base load (talon, from the 30-min curve) not already explained by an
//   appliance that runs around the clock (a fridge on a plug, a box declared at 24 h/day);
// - what remains unexplained (cooking, lighting, short uses…).
// Approximations, said in the card: a fridge cycles, so its average power is only roughly
// what it adds to the night base load.
import { bucketKey, bucketKeys } from './aggregate';
import type { ShellyPrefs } from './shelly-prefs';

export interface ShellyDoc {
  // S-1.30: `channels` on a clamp meter (its series are the channel keys pNcM, with `parent`)
  plugs?: Record<string, { name: string; model?: string; gen?: string; usable?: boolean; channels?: number; parent?: string; channel?: string }>;
  daily?: Record<string, Record<string, number>>; // plug -> day -> Wh
  estimated?: Record<string, Record<string, number>>;
  until?: Record<string, string>; // days before are complete
}

export interface Declared {
  name: string;
  watts: number;
  hours: number; // per day, 24 = always on (part of the standby base load)
}

/** #702: the brands of plugs the collector reads, each in its own document (D108 a). */
export type PlugBrand = 'shelly' | 'meross';
/** The documents of the plugs, by brand (Meross: the same shape as Shelly's, #701). */
export type PlugDocs = Partial<Record<PlugBrand, ShellyDoc | null | undefined>>;

export interface Plug {
  key: string;
  name: string;
  daily: Map<string, number>; // day -> kWh, complete days only (a day without reading is absent, never 0)
  brand?: PlugBrand; // absent: Shelly
}

export interface Part {
  name: string;
  kind: 'plug' | 'declared' | 'talon' | 'unexplained';
  kwh: number; // over the window
  watts: number; // average power over the window (a plug: see breakdown)
  permanent: boolean; // runs around the clock (counted inside the talon)
  measuredDays?: number; // plugs: days actually measured in the window
  brand?: PlugBrand; // plugs: who measured it (absent: Shelly)
}

export interface Breakdown {
  days: string[];
  linky: number;
  heating: number;
  water: number;
  rest: number;
  parts: Part[];
  talonWatts: number | null; // gross standby base load from the curve (the figure of the Veille page)
  /** #348: watts of that standby already inside the permanent parts (≤ talonWatts), so not counted twice. */
  talonInParts: number;
  over: number; // kWh by which plugs + declared + talon exceed the rest (0 when consistent)
}

const PERMANENT_CV = 0.3; // daily kWh this steady (coefficient of variation) = always-on appliance
// A Meross day at 0 Wh is not kept (collector/meross.py), so steady measured days are not enough: a
// weekly cycle is steady too. Always on = also measured more than half the days from its first to its
// last measured day of the period (threshold kept by the owner, 26/12, #871). Discarded: half of the whole period (a plug
// added recently would never be permanent); no missing day at all (one offline night would drop a
// fridge). Known limit: a steady appliance used every other day or more often is still taken as always on.
const MEROSS_PERMANENT_SHARE = 0.5;
// #871 L8: the longest hole of that span, when it lasts more than this many days, is an outage of the
// plug and leaves the count: a fridge offline from March to September is still always on. One hole
// only: an appliance used once a month has a long hole between every two uses.
const OUTAGE_DAYS = 14;
// #871 L6: one wash the day before the end of the period is not a wash a day all year.
const PACE_DAYS = 28;

/** Is a plug measured on these days (ranks in the period, ascending) measured most of the time it was there? */
function mostlyMeasured(at: number[]): boolean {
  const hole = at.reduce((max, i, k) => (k ? Math.max(max, i - at[k - 1] - 1) : 0), 0);
  const span = at[at.length - 1] - at[0] + 1 - (hole > OUTAGE_DAYS ? hole : 0);
  return at.length > MEROSS_PERMANENT_SHARE * span;
}

/**
 * Plugs of the collector's documents, Shelly and (#702) Meross: usable ones, complete days only,
 * kWh. One function for both brands (AGENTS.md § 5). The keys differ by brand (Shelly « p0 »,
 * Meross « m0 », collector/meross.py PREFIX); a key found in both documents is taken once, Shelly's,
 * so that no energy is counted twice in the breakdown.
 */
export function plugsFrom(docs: PlugDocs, prefs: ShellyPrefs): { plugs: Plug[]; unusable: string[]; silent: string[] } {
  const plugs: Plug[] = [];
  const unusable: string[] = [];
  const silent: string[] = []; // #702: usable plugs without any day (offline since added, no history)
  const seen = new Set<string>();
  for (const brand of ['shelly', 'meross'] as const) {
    const doc = docs[brand];
    for (const [key, p] of Object.entries(doc?.plugs ?? {})) {
      if (seen.has(key)) continue;
      seen.add(key);
      const name = prefs.names[key] ?? p.name;
      if (p.usable === false) {
        unusable.push(name);
        continue;
      }
      // A clamp meter is read channel by channel; a channel on the main supply or on the water
      // heater (already counted by Intuis) is not an "other usage".
      if (p.channels || prefs.roles[key]) continue;
      const until = doc?.until?.[key] ?? '9999-12-31';
      const daily = new Map<string, number>();
      for (const [d, wh] of Object.entries(doc?.daily?.[key] ?? {})) if (d < until) daily.set(d, wh / 1000);
      if (daily.size) plugs.push({ key, name, daily, ...(brand === 'meross' ? { brand } : {}) });
      else silent.push(name);
    }
  }
  return { plugs, unusable, silent };
}

/** Fewer measured days say nothing about how an appliance is used. */
export const STEADY_MIN_DAYS = 5;
function steady(values: number[]): boolean {
  if (values.length < STEADY_MIN_DAYS || values.some((v) => v <= 0)) return false;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
  return sd / mean < PERMANENT_CV;
}

/**
 * Always-on appliance (a fridge, a box): steady on its measured days `vals`, whose ranks in the
 * period are `at` (ascending). One rule for the breakdown and for « Quand lancer une machine » (#1200).
 */
export const alwaysOn = (p: Pick<Plug, 'brand'>, vals: number[], at: number[]): boolean => steady(vals) && (p.brand !== 'meross' || mostlyMeasured(at));

export function breakdown(opts: {
  days: string[];
  linky: Map<string, number>; // kWh
  heating: Map<string, number>; // kWh per day
  water: Map<string, number>;
  plugs: Plug[];
  declared: Declared[];
  talonWatts: number | null;
}): Breakdown {
  const n = opts.days.length;
  const sum = (m: Map<string, number>) => opts.days.reduce((s, d) => s + (m.get(d) ?? 0), 0);
  const linky = sum(opts.linky);
  const heating = sum(opts.heating);
  const water = sum(opts.water);
  const rest = Math.max(0, linky - heating - water);
  const hours = n * 24;
  const parts: Part[] = [];
  for (const p of opts.plugs) {
    const at = opts.days.flatMap((d, i) => (p.daily.has(d) ? [i] : []));
    if (!at.length) continue;
    const vals = at.map((i) => p.daily.get(opts.days[i])!);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    // V1 (owner, 26/12/2026): a day without reading is never estimated, whatever the brand (#702
    // criterion 3, A22: the same kWh as « Électroménager »; an idle cycle appliance has such days,
    // collector/meross.py drops 0 Wh). The line carries the measured days only, and says so.
    const meross = p.brand === 'meross';
    const kwh = mean * vals.length;
    const permanent = alwaysOn(p, vals, at);
    // average power: a permanent Meross shows its running one, and so does a Shelly (its pace on
    // the days it measured; a Meross that works by cycles averages over the period, from the first
    // day it ever measured when it was added within it, #871 L6, and never over less than PACE_DAYS)
    const first = [...p.daily.keys()].reduce((a, d) => (d < a ? d : a));
    const there = first === opts.days[at[0]] ? Math.min(n, Math.max(n - at[0], PACE_DAYS)) : n;
    const watts = !meross || permanent ? (mean * 1000) / 24 : (kwh * 1000) / (there * 24);
    parts.push({ name: p.name, kind: 'plug', kwh, watts, permanent, measuredDays: vals.length, ...(p.brand ? { brand: p.brand } : {}) });
  }
  for (const d of opts.declared) {
    const h = Math.min(24, Math.max(0, d.hours));
    const kwh = (d.watts * h * n) / 1000;
    parts.push({ name: d.name, kind: 'declared', kwh, watts: (kwh * 1000) / hours, permanent: h >= 24 });
  }
  let talonInParts = 0;
  if (opts.talonWatts !== null && n) {
    // #348: the « Veille » part is what the night base load leaves once the permanent parts
    // (a fridge, a circuit of the board measured round the clock, a box at 24 h/day) are taken
    // out: they already run at night. The gross figure (Veille page) and the share already in
    // the parts are kept, so that the card can say why the two differ. Only the energy a line
    // carries is taken out: a plug measured part of the period carries its measured days only,
    // the rest of what it draws stays in « Veille », not in « Non attribué ».
    const always = parts.filter((p) => p.permanent).reduce((s, p) => s + (p.kwh * 1000) / hours, 0);
    talonInParts = Math.min(opts.talonWatts, always);
    const watts = opts.talonWatts - talonInParts;
    parts.push({ name: 'Veille', kind: 'talon', watts, kwh: (watts * hours) / 1000, permanent: true });
  }
  const explained = parts.reduce((s, p) => s + p.kwh, 0);
  const left = rest - explained;
  if (n) parts.push({ name: 'Non attribué', kind: 'unexplained', kwh: Math.max(0, left), watts: (Math.max(0, left) * 1000) / hours, permanent: false });
  return { days: opts.days, linky, heating, water, rest, parts, talonWatts: opts.talonWatts, talonInParts, over: Math.max(0, -left) };
}

// ------------------------------------------------------------------ #702: « Électroménager »
export interface ApplianceUse {
  key: string;
  name: string;
  /** kWh of the days this plug measured in the period (a day without reading adds nothing, never 0 nor a mean). */
  kwh: number;
  /** Days of the period this plug measured. */
  measured: number;
  /** Days of the period without a reading of this plug (offline, unplugged, before its first day). */
  missing: string[];
}

export interface Appliances {
  /** Days of the period. */
  days: number;
  /** Sum of the plugs over the days each one measured. */
  kwh: number;
  parts: ApplianceUse[];
  /** A plug misses a day of the period: the total is « incomplet ». */
  incomplete: boolean;
  /** Per bucket (day or month): the sum measured (null: no plug measured any day of it, drawn as
   * absent) and the plug-days missing in it (hatched, said in the tooltip). */
  buckets: { key: string; kwh: number | null; missing: number }[];
}

/**
 * #702 (D105 b): the « Électroménager » usage, the sum of the Meross plugs over [from, to], with
 * the detail by appliance. Only the days measured are summed: a missing day is neither 0 nor an
 * estimate (A22); it makes the total « incomplet » and is counted per plug. These kWh are already
 * inside the meter's « autres usages »: nothing here is added to the meter.
 */
export function appliances(plugs: Plug[], from: string, to: string, gran: 'day' | 'month' = 'day'): Appliances {
  const days = from <= to ? bucketKeys(from, to, 'day') : [];
  const parts: ApplianceUse[] = [];
  const sum = new Map<string, number>();
  const miss = new Map<string, number>();
  for (const p of plugs) {
    let kwh = 0;
    const missing: string[] = [];
    for (const d of days) {
      const v = p.daily.get(d);
      const b = bucketKey(d, gran);
      if (v === undefined) {
        missing.push(d);
        miss.set(b, (miss.get(b) ?? 0) + 1);
      } else {
        kwh += v;
        sum.set(b, (sum.get(b) ?? 0) + v);
      }
    }
    parts.push({ key: p.key, name: p.name, kwh, measured: days.length - missing.length, missing });
  }
  parts.sort((a, b) => b.kwh - a.kwh || a.key.localeCompare(b.key));
  return {
    days: days.length,
    kwh: parts.reduce((s, p) => s + p.kwh, 0),
    parts,
    incomplete: parts.some((p) => p.missing.length > 0),
    buckets: (days.length ? bucketKeys(from, to, gran) : []).map((key) => ({ key, kwh: sum.get(key) ?? null, missing: miss.get(key) ?? 0 })),
  };
}

/** kWh per year of a constant power. */
export const kwhPerYear = (watts: number) => (watts * 8760) / 1000;

/** Validated appliance typed by the user, or an error message. */
export function parseDeclared(name: string, watts: string, hours: string): Declared | string {
  const n = name.trim().slice(0, 40);
  const w = Number(watts.replace(',', '.'));
  const h = Number(hours.replace(',', '.'));
  if (!n) return 'Nom du poste manquant.';
  if (!Number.isFinite(w) || w <= 0 || w > 10000) return 'Puissance entre 0 et 10 000 W.';
  if (!Number.isFinite(h) || h <= 0 || h > 24) return 'Durée entre 0 et 24 h par jour.';
  return { name: n, watts: w, hours: h };
}

/** The appliances read back from this device, or from a file of typed data (carried.ts): each as the form takes it. */
export function validDeclared(v: unknown): Declared[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x: unknown) => {
    const o = x && typeof x === 'object' ? (x as Partial<Record<keyof Declared, unknown>>) : {};
    if (typeof o.name !== 'string' || typeof o.watts !== 'number' || typeof o.hours !== 'number') return [];
    const d = parseDeclared(o.name, String(o.watts), String(o.hours));
    return typeof d === 'string' ? [] : [d];
  });
}
