// #1200: « Quand lancer une machine » (Usages → Électroménager): whether the off-peak hours are on
// now or when they start next, and what moving a day of use of each appliance into them is worth.
// The ranges are those of the contract (offpeak.ts: per season, dated); the prices are those of
// the day (pricing.ts). The plugs give one total a day: the hour of a cycle is not known, and
// never guessed. Pure functions, tested in machine.test.ts; mounted by views/machine.ts.
import { addDays, bucketKeys } from './aggregate';
import { type Plug, STEADY_MIN_DAYS, alwaysOn } from './breakdown';
import { localNow } from './curve';
import { dayLong, fmtKwh, withUnit } from './glossary';
import { type HcRange, minuteText, minutes } from './offpeak';
import { OFFERS } from './offers';
import type { HcHp } from './pricing';

const MINUTE = 60_000;
/** Every UTC offset in use is a multiple of a quarter of an hour: the local time is read once per quarter. */
const QUARTER = 15 * MINUTE;
/** A range inside the hour that spring skips is missing one day: the next one may be two days away. */
const LOOKAHEAD = 3 * 1440 * MINUTE;

export interface LocalTime {
  day: string; // YYYY-MM-DD, in the home's time zone
  minute: number;
}
export interface OffPeakMoment {
  /** Off-peak now. */
  on: boolean;
  today: string;
  /** When that changes (instant, and local time); null when it never does. */
  next: (LocalTime & { at: number }) | null;
}

/**
 * Off-peak or not at `now`, and the next change. Walks the real minutes and reads each one on the
 * home's clock with the ranges of its own day (`rangesOn`, offpeak.ts rangesOfDay), so a range over
 * midnight, a change of season and a daylight saving day need no rule of their own.
 */
export function offPeakMoment(rangesOn: (day: string) => HcRange[], now: number, tz: string): OffPeakMoment {
  const start = Math.floor(now / MINUTE) * MINUTE;
  const masks = new Map<string, boolean[]>();
  const off = (l: LocalTime): boolean => {
    let m = masks.get(l.day);
    if (!m) masks.set(l.day, (m = minutes(rangesOn(l.day))));
    return m[l.minute];
  };
  let local = localNow(tz, start);
  const today = local.day;
  const on = off(local);
  for (let t = start + MINUTE; t <= start + LOOKAHEAD; t += MINUTE) {
    local = t % QUARTER === 0 ? localNow(tz, t) : { day: local.day, minute: local.minute + 1 };
    if (off(local) !== on) return { on, today, next: { ...local, at: t } };
  }
  return { on, today, next: null };
}

/** « à 22 h », « demain à 2 h 15 », « le 30 mars à 2 h 10 ». */
function whenText(next: LocalTime, today: string): string {
  const at = `à ${minuteText(next.minute)}`;
  if (next.day === today) return at;
  return next.day === addDays(today, 1) ? `demain ${at}` : `le ${dayLong(next.day, false)} ${at}`;
}

/** The two lines of the card: the state now, and what to do of it. */
export function momentText(m: OffPeakMoment): { title: string; sub: string } {
  if (m.on)
    return {
      title: `Heures creuses maintenant${m.next ? `, jusqu’à ${minuteText(m.next.minute)}` : ''}`,
      sub: 'C’est le bon moment pour lancer une machine ; ce qui tourne après la fin de la plage est au prix des heures pleines.',
    };
  return { title: 'Heures pleines maintenant', sub: m.next ? `Prochaines heures creuses ${whenText(m.next, m.today)}.` : '' };
}

/**
 * Whether the contract has off-peak hours: never with a single-price offer (`offer`: the one of the
 * day, null with typed prices), whatever ranges were read or typed before it; else two different
 * prices that day. Prices unknown (none typed, tariffs not loaded): only ranges read or typed say
 * so, never the assumed ones.
 */
export const hasOffPeak = (price: Pick<HcHp, 'hp' | 'hc'> | null, rangesKnown: boolean, offer: string | null): boolean =>
  OFFERS.find((o) => o.id === offer)?.offPeak !== false && (price ? price.hp > price.hc : rangesKnown);

/** A day of use: at least this much; the collector's threshold (appliances.py RUN_DAY_MIN_WH, held by machine.test.ts). */
export const RUN_DAY_MIN_KWH = 0.1;
/** Under this many cents (« quelques centimes »), moving a day of use « ne change presque rien ». */
export const SMALL_CENTS = 5;

export interface ShiftGain {
  name: string;
  /** `always`: runs all the time, nothing to move; `few`: too few days measured to tell. */
  kind: 'gain' | 'always' | 'few';
  /** Days of use, and their mean energy. */
  days: number;
  kwh: number;
  /** Whole cents saved by a day of use wholly moved from peak to off-peak hours. */
  cents: number;
}

/** What moving a day of use is worth, per plug, over the days measured in [from, to]; the biggest first. */
export function shiftGains(plugs: Plug[], from: string, to: string, price: Pick<HcHp, 'hp' | 'hc'>): ShiftGain[] {
  const days = bucketKeys(from, to, 'day');
  return plugs
    .map((p): ShiftGain => {
      const at = days.flatMap((d, i) => (p.daily.has(d) ? [i] : []));
      const vals = at.map((i) => p.daily.get(days[i])!);
      const run = vals.filter((v) => v >= RUN_DAY_MIN_KWH);
      const kwh = run.length ? run.reduce((s, v) => s + v, 0) / run.length : 0;
      const kind = vals.length < STEADY_MIN_DAYS || !run.length ? 'few' : alwaysOn(p, vals, at) ? 'always' : 'gain';
      return { name: p.name, kind, days: run.length, kwh, cents: kind === 'gain' ? Math.round(kwh * (price.hp - price.hc) * 100) : 0 };
    })
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, 'fr'));
}

const eur2 = (v: number) => withUnit(v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), '€');
/** The row of an appliance: its days of use and, in euros, what moving one is worth. */
export function gainText(g: ShiftGain): { sub: string; value: string } {
  if (g.kind === 'few') return { sub: 'trop peu de jours d’utilisation relevés pour le dire', value: '—' };
  if (g.kind === 'always') return { sub: 'consommation régulière, comme un appareil toujours allumé : rien à décaler', value: '—' };
  const use = `${fmtKwh(g.kwh)} par jour d’utilisation (${g.days} jour${g.days > 1 ? 's' : ''})`;
  return {
    sub: g.cents < SMALL_CENTS ? `cela ne change presque rien · ${use}` : use,
    value: g.cents < 1 ? `moins de ${eur2(0.01)}` : `≈ ${eur2(g.cents / 100)}`,
  };
}
