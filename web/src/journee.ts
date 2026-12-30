// #771 « Ma journée » (proposed name): one day of electricity, the Linky total and its split —
// each radiator, the water heater, each Meross and Shelly plug, and the rest the meter counts that
// no device measures. Pure, no DOM, unit-tested (journee.test.ts).
//
// No new sum (AGENTS.md § 5): the meter, heating and water heater go through `breakdown`, the plugs
// through `appliances` (both breakdown.ts, the functions of « Autres usages en détail » and of
// « Électroménager »), on the plugs `plugsFrom` read.
//
// A source without a reading that day is NOT MEASURED (null), never 0 (A22): a radiator without a
// record or with an estimated day (rebuilt from a monthly total, D105–D109), a plug offline, a meter
// day missing. What is not measured stays inside the rest, which says so.
import { type DayRecord, rawRecords } from './aggregate';
import { type Plug, type PlugBrand, appliances, breakdown } from './breakdown';

/**
 * Below this, a meter smaller than the sum of the devices is rounding between sources read at
 * different times (Intuis per room, Linky per day): no « écart » is written. It only changes what
 * is said, not what is computed (the figures are the same either way): chosen by judgement, as the
 * rounding of the kWh shown (one decimal); proposed, to be confirmed.
 */
export const DAY_TOLERANCE_KWH = 0.1;

export interface DaySource {
  key: string;
  name: string;
  /** kWh of the day; null: not measured that day (never 0). */
  kwh: number | null;
  /** Why it is not measured: no reading, a day rebuilt from a monthly total, or switched off on purpose. */
  why?: 'absent' | 'estimated' | 'stopped';
  /** « stopped »: since when, in the words of Pièces (room-offline.ts offlineText). */
  note?: string;
  /** #1183: « Chambres » measured in part: `kwh` holds its other bedrooms only (`of`: those expected). */
  partial?: { missing: number; of: number };
  /** Plugs: who measured it. */
  brand?: PlugBrand;
}

/** Devices measured, out of those expected. */
export interface Tally {
  measured: number;
  of: number;
}

export interface DaySplit {
  day: string;
  /** Linky total of the day; null: no meter reading that day. */
  linky: number | null;
  radiators: DaySource[];
  /** Sum of the radiators measured that day. */
  heating: number;
  /**
   * #1190: radiators measured out of those expected, each bedroom of « Chambres » on its own: the same
   * count in both views. One switched off on purpose is not expected (it draws nothing).
   */
  counted: Tally;
  water: DaySource[];
  /** Sum of the water heaters measured that day. */
  waterKwh: number;
  plugs: DaySource[];
  /** Sum of the plugs measured that day. */
  plugsKwh: number;
  /** Linky − everything measured, never negative; null without the meter. */
  rest: number | null;
  /** kWh the devices measure beyond the meter (0 when consistent, see DAY_TOLERANCE_KWH). */
  over: number;
  /** Names of the sources not measured that day, or in part (counted inside the rest when the meter is there). */
  unmeasured: string[];
}

interface Room {
  id: string;
  name: string;
  category: string;
}

/** #1183: the bedrooms behind « Chambres » (household view). */
export interface Grouped {
  /** Raw id of each bedroom with data → id of the group. */
  roomMap: ReadonlyMap<string, string>;
  /** The name shown for a raw id: never the bedroom's own (views/offline-rooms.ts roomNameShown, #1182). */
  nameOf: (id: string) => string;
}

function devices(rooms: Room[], cat: 'heating' | 'water_heater', recs: DayRecord[], estimated: Set<string>, stopped?: ReadonlyMap<string, string>, grouped?: Grouped, tally: Tally = { measured: 0, of: 0 }): DaySource[] {
  /** One room, or one bedroom of the group, on its own record. */
  const source = (key: string, name: string, rec: DayRecord | undefined): DaySource => {
    // a radiator switched off on purpose may still send days at 0: they are no reading (withoutIdleStops)
    const note = stopped?.get(key);
    if (note && !rec?.kwh) return { key, name, kwh: null, why: 'stopped', note };
    if (!rec) return { key, name, kwh: null, why: 'absent' };
    if (estimated.has(`${rec.room}|${rec.day}`)) return { key, name, kwh: null, why: 'estimated' };
    return { key, name, kwh: rec.kwh };
  };
  const count = (list: DaySource[]) => {
    const expected = list.filter((d) => d.why !== 'stopped');
    tally.of += expected.length;
    tally.measured += expected.filter((d) => d.kwh !== null).length;
    return expected.length;
  };
  return rooms
    .filter((r) => r.category === cat)
    .map(({ id, name }) => {
      const rec = recs.find((r) => r.room === id && r.cat === cat);
      const ids = [...(grouped?.roomMap ?? [])].filter(([, group]) => group === id).map(([raw]) => raw);
      if (!ids.length) {
        const one = source(id, name, rec);
        count([one]);
        return one;
      }
      const parts = rec ? rawRecords([rec]) : [];
      const beds = ids.map((raw) => source(raw, name, parts.find((p) => p.room === raw)));
      const of = count(beds);
      const missing = beds.filter((b) => b.kwh === null && b.why !== 'stopped');
      if (beds.every((b) => b.kwh === null)) return { ...(missing[0] ?? beds[0]), key: id };
      const kwh = measuredSum(beds);
      return missing.length ? { key: id, name: grouped!.nameOf(missing[0].key), kwh, partial: { missing: missing.length, of } } : { key: id, name, kwh };
    });
}

const measuredSum = (list: DaySource[]) => list.reduce((s, d) => s + (d.kwh ?? 0), 0);

/** The split of one day. `rooms`: the rooms shown (activeRooms), radiators and water heaters among them. */
export function daySplit(opts: {
  day: string;
  linky: Map<string, number>;
  records: DayRecord[];
  rooms: Room[];
  estimated: Set<string>;
  plugs: Plug[];
  /** Plugs named by the collector without any day (plugsFrom). */
  silent?: string[];
  /** Rooms (raw ids) switched off on purpose that day (stoppedNotes), with what Pièces says of them. */
  stopped?: ReadonlyMap<string, string>;
  grouped?: Grouped;
}): DaySplit {
  const { day } = opts;
  const recs = opts.records.filter((r) => r.day === day);
  const counted: Tally = { measured: 0, of: 0 };
  const radiators = devices(opts.rooms, 'heating', recs, opts.estimated, opts.stopped, opts.grouped, counted);
  const water = devices(opts.rooms, 'water_heater', recs, opts.estimated, opts.stopped);
  const heating = measuredSum(radiators);
  const waterKwh = measuredSum(water);

  // the plugs, through the « Électroménager » sum: a day without reading is « missing », never 0
  const a = appliances(opts.plugs, day, day);
  const brandOf = new Map(opts.plugs.map((p) => [p.key, p.brand ?? 'shelly'] as const));
  const plugs: DaySource[] = [
    ...a.parts.map((p) => ({ key: p.key, name: p.name, kwh: p.measured ? p.kwh : null, brand: brandOf.get(p.key), ...(p.measured ? {} : { why: 'absent' as const }) })),
    ...(opts.silent ?? []).map((name) => ({ key: `silent:${name}`, name, kwh: null, why: 'absent' as const })),
  ];
  const plugsKwh = a.kwh;

  // the meter, heating and water heater through `breakdown` (one day): its `rest` is Linky −
  // heating − water heater, never negative; the plugs are inside that rest (they are « autres usages »)
  const linky = opts.linky.get(day) ?? null;
  let rest: number | null = null;
  let over = 0;
  if (linky !== null) {
    const b = breakdown({
      days: [day],
      linky: opts.linky,
      heating: new Map([[day, heating]]),
      water: new Map([[day, waterKwh]]),
      plugs: [],
      declared: [],
      talonWatts: null,
    });
    rest = Math.max(0, b.rest - plugsKwh);
    over = Math.max(0, b.heating + b.water + plugsKwh - b.linky);
  }
  // switched off on purpose, it draws nothing: no part of the rest
  const unmeasured = [...radiators, ...water, ...plugs].filter((d) => d.partial || (d.kwh === null && d.why !== 'stopped')).map((d) => d.name);
  return { day, linky, radiators, heating, counted, water, waterKwh, plugs, plugsKwh, rest, over, unmeasured };
}
