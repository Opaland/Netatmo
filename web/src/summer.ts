// #1197: « Pièces trop chaudes l'été »: per room, the hours above a threshold by day and by night,
// against the previous summer on the days read in both, the highest temperature and what the end of
// the night leaves above outdoors. Pure functions, no DOM: unit-tested in summer.test.ts.
//
// Thresholds (D213), read on 30/12/2026: the summer comfort of the French building code RE2020 counts
// the discomfort above 26 °C at night and above a limit of 26 to 28 °C by day (it follows the days
// before); 28 °C is the top of that range. The code adds up degree-hours, on the hours a home is occupied, in
// a reference summer and on the operative temperature: the thresholds are borrowed, not its result.
// - https://rt-re-batiment.developpement-durable.gouv.fr/IMG/pdf/seq5-thematique_confort_dete.pdf
// - https://www.pays-de-la-loire.developpement-durable.gouv.fr/IMG/pdf/210917_presentation_re2020_webinaire-pdl-confort-ete-cerema.pdf
//   (« Période de jour en été est par convention 6h-22h »)
// Summer: 1 June to 15 September, the season of the national heat and health watch (page of 2023):
// - https://sante.gouv.fr/loccasion-du-demarrage-de-la-surveillance-sanitaire-de-la-saison-estivale-partir-du-1er-juin-les-autorites-rappellent-les-gestes-adopter-par-tous
import { signed } from './comfort';
import { minusYears } from './aggregate';
import type { StationHourly } from './comfort';
import { type Day30, unpack } from './room30';

/** °C, strictly above: by day, by night. */
export const HOT_DAY = 28;
export const HOT_NIGHT = 26;
/** Local hours of the day, the second one excluded; the rest is the night. */
export const DAY_FROM = 6;
export const DAY_TO = 22;
const SUMMER_FROM = '06-01';
const SUMMER_TO = '09-15';
/** Hours a day needs to be counted: with fewer, « no hot hour » could be the hours that are missing. */
export const READ_HOURS = 18;
/** Grouped bedrooms: one read on fewer than this share of the days of the most read one is left out of the group. */
export const GROUP_SHARE = 0.5;
/** The end of the night: the two hours before DAY_FROM. */
const DAWN = [DAY_FROM - 2, DAY_FROM - 1];

/** « YYYY-MM-DDTHH » (local) -> °C. A missing hour is absent, never 0. */
export type Hours = Map<string, number>;
export interface Source {
  kind: 'station' | 'radiator';
  hours: Hours;
}

export interface Summer {
  year: number;
  from: string;
  /** Last day of the summer, or of the data while it is running. */
  to: string;
  /** The data ends within the summer. */
  running: boolean;
}

/** The summer the data ends in, else the last one finished. */
export function summerOf(last: string): Summer {
  const md = last.slice(5);
  const year = Number(last.slice(0, 4)) - (md < SUMMER_FROM ? 1 : 0);
  const running = md >= SUMMER_FROM && md <= SUMMER_TO;
  return { year, from: `${year}-${SUMMER_FROM}`, to: running ? last : `${year}-${SUMMER_TO}`, running };
}

export function stationHours(hourly: StationHourly | null, module: string): Hours {
  const out: Hours = new Map();
  for (const [h, v] of hourly?.get(module) ?? []) if (typeof v[0] === 'number') out.set(h, v[0]);
  return out;
}

/** The probe of a radiator, hour by hour: the mean of the half hours read. */
export function radiatorHours(days: Map<string, Day30> | undefined, from: string): Hours {
  const out: Hours = new Map();
  for (const [day, cols] of days ?? []) {
    if (day < from) continue;
    const t = unpack(cols[2]);
    for (let h = 0; h < 24; h++) {
      const read = [t[2 * h], t[2 * h + 1]].filter((v): v is number => v !== null);
      if (read.length) out.set(`${day}T${String(h).padStart(2, '0')}`, read.reduce((a, b) => a + b, 0) / read.length);
    }
  }
  return out;
}

/** Several rooms shown as one: the hottest at each hour, on the hours all of them were read. */
export function hottest(rooms: Hours[]): Hours {
  if (rooms.length === 1) return rooms[0];
  const out: Hours = new Map();
  for (const [h, t] of rooms[0] ?? []) {
    const all = rooms.map((r) => r.get(h));
    if (all.every((v) => v !== undefined)) out.set(h, Math.max(t, ...(all as number[])));
  }
  return out;
}

export interface HotHours {
  day: number;
  night: number;
}
export interface Heat extends HotHours {
  /** Days counted -> their hot hours. A day that is not here was not read: it is not a cool day. */
  days: Map<string, HotHours>;
  /** Days with some hours, too few to be counted (in a group: or not read in every bedroom). */
  partial: Set<string>;
  /** The highest reading, on any hour read. */
  max: Peak | null;
  /** The highest reading above the threshold of its hour, on any hour read: a day not counted can hold it. */
  hot: Peak | null;
}
export interface Peak {
  t: number;
  at: string;
}
const higher = (a: Peak | null, b: Peak | null): Peak | null => (!a || (b && (b.t > a.t || (b.t === a.t && b.at < a.at))) ? b : a);

export function heatOf(hours: Hours, from: string, to: string): Heat {
  const read = new Map<string, HotHours & { n: number }>();
  let max: Peak | null = null;
  let hot: Peak | null = null;
  for (const [at, t] of hours) {
    const d = at.slice(0, 10);
    if (d < from || d > to) continue;
    const h = Number(at.slice(11, 13));
    const cell = read.get(d) ?? { n: 0, day: 0, night: 0 };
    cell.n++;
    const byDay = h >= DAY_FROM && h < DAY_TO;
    const over = t > (byDay ? HOT_DAY : HOT_NIGHT);
    if (over) cell[byDay ? 'day' : 'night']++;
    read.set(d, cell);
    max = higher(max, { t, at });
    if (over) hot = higher(hot, { t, at });
  }
  const out: Heat = { day: 0, night: 0, days: new Map(), partial: new Set(), max, hot };
  for (const [d, { n, day, night }] of [...read].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (n < READ_HOURS) {
      out.partial.add(d);
      continue;
    }
    out.days.set(d, { day, night });
    out.day += day;
    out.night += night;
  }
  return out;
}

export interface Compared {
  /** Dates counted in both summers. */
  days: number;
  now: HotHours;
  before: HotHours;
}

/** The two summers on the dates counted in both; null when there is none. */
export function sameDays(now: Heat, before: Heat): Compared | null {
  const out: Compared = { days: 0, now: { day: 0, night: 0 }, before: { day: 0, night: 0 } };
  for (const [d, a] of now.days) {
    const b = before.days.get(minusYears(d));
    if (!b) continue;
    out.days++;
    out.now.day += a.day;
    out.now.night += a.night;
    out.before.day += b.day;
    out.before.night += b.night;
  }
  return out.days ? out : null;
}

/** The mean of the last two hours of the night that ends on `day` (both read), else null. */
export function dawn(hours: Hours, day: string): number | null {
  const t = DAWN.map((h) => hours.get(`${day}T${String(h).padStart(2, '0')}`));
  return t.every((v) => v !== undefined) ? (t as number[]).reduce((a, b) => a + b, 0) / t.length : null;
}

/** #1241: the gap as the table says it; one night alone is said, it is no mean. */
export function gapText(gap: { mean: number; nights: number } | null): string {
  if (!gap) return '—';
  const v = `${signed(gap.mean)}\u00a0°C`;
  return gap.nights === 1 ? `${v} <small class="muted">(une seule nuit)</small>` : v;
}

/** What the room keeps above outdoors at the end of the night (°C), on the nights both were read. */
export function dawnGap(hours: Hours, outdoor: (day: string) => number | null, from: string, to: string): { mean: number; nights: number } | null {
  let sum = 0;
  let nights = 0;
  for (const day of new Set([...hours.keys()].map((h) => h.slice(0, 10)))) {
    if (day < from || day > to) continue;
    const [a, b] = [dawn(hours, day), outdoor(day)];
    if (a === null || b === null) continue;
    sum += a - b;
    nights++;
  }
  return nights ? { mean: sum / nights, nights } : null;
}

export interface RoomSummer {
  /** The sources read this summer (one, or one per bedroom of a group). */
  kinds: Source['kind'][];
  heat: Heat;
  gap: { mean: number; nights: number } | null;
  compared: Compared | null;
  /** The comparison comes from the other sensor of the room: the first one did not know the previous summer. */
  comparedKind: Source['kind'] | null;
  /** Rooms in the comparison: a bedroom hardly read the previous summer is left out of both sides. */
  comparedRooms: number;
  /** Rooms of the group without a day counted this summer. */
  silent: number;
  /** Rooms of the group left out: read on far fewer days than the most read one (GROUP_SHARE). */
  sparse: number;
  /** The hot hours of the hottest room left out, on its own days counted; null when none had any. */
  aside: { hours: number; days: number } | null;
}

/** No line for this room this summer: nothing read, incomplete days only, or bedrooms never read together. */
export interface NoSummer {
  unread: 'silent' | 'partial' | 'apart';
  hot: Peak | null;
  max: Peak | null;
}

/**
 * One line of the page. `members`: the rooms it shows (several for the grouped bedrooms), each with its
 * sensors, the preferred one first. One sensor per room, the one that read the most days: two sensors
 * are never mixed in a sum, nor compared with each other from one summer to the next (a radiator probe
 * and a module do not read the same temperature). A group is read on the hours all its bedrooms were, so
 * one hardly read is left out (GROUP_SHARE); its peak stays in `max` and `hot`, its hot hours in `aside`.
 */
export function roomSummer(members: Source[][], outdoor: (day: string) => number | null, s: Summer): RoomSummer | NoSummer {
  const heat = (h: Hours) => heatOf(h, s.from, s.to);
  const before = (h: Hours) => heatOf(h, minusYears(s.from), minusYears(s.to));
  const read = members.flatMap((sources) => {
    const all = sources.map((x) => ({ x, heat: heat(x.hours) })).filter((r) => r.heat.max);
    return all.length ? [all.reduce((a, b) => (b.heat.days.size > a.heat.days.size ? b : a))] : [];
  });
  const most = Math.max(0, ...read.map((r) => r.heat.days.size));
  const hot = read.reduce<Peak | null>((a, r) => higher(a, r.heat.hot), null);
  const max = read.reduce<Peak | null>((a, r) => higher(a, r.heat.max), null);
  if (!most) return { unread: read.length ? 'partial' : 'silent', hot, max };
  const counted = read.filter((r) => r.heat.days.size > 0);
  const kept = counted.filter((r) => r.heat.days.size >= most * GROUP_SHARE);
  const aside = counted
    .filter((r) => !kept.includes(r))
    .map((r) => ({ hours: r.heat.day + r.heat.night, days: r.heat.days.size }))
    .reduce<RoomSummer['aside']>((a, r) => (r.hours > (a?.hours ?? 0) ? r : a), null);
  const best = kept.map((r) => r.x);
  const hours = hottest(best.map((x) => x.hours));
  const now = heat(hours);
  if (!now.days.size) return { unread: 'apart', hot, max };
  now.max = max;
  now.hot = hot;
  now.partial = new Set(read.flatMap((r) => [...r.heat.days.keys(), ...r.heat.partial]).filter((day) => !now.days.has(day)));
  const past = best.map((x) => before(x.hours).days.size);
  const both = best.filter((_, i) => past[i] >= Math.max(...past) * GROUP_SHARE);
  const shared = both.length === best.length ? hours : hottest(both.map((x) => x.hours));
  let compared = sameDays(heat(shared), before(shared));
  let comparedKind: RoomSummer['comparedKind'] = null;
  if (!compared && members.length === 1)
    for (const other of members[0]) {
      if (other === best[0]) continue;
      const c = sameDays(heat(other.hours), before(other.hours));
      if (c && c.days > (compared?.days ?? 0)) [compared, comparedKind] = [c, other.kind]; // #1241
    }
  return { kinds: best.map((x) => x.kind), heat: now, gap: dawnGap(hours, outdoor, s.from, s.to), compared, comparedKind, comparedRooms: both.length, silent: members.length - counted.length, sparse: counted.length - kept.length, aside };
}
