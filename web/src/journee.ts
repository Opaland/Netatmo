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
import type { DayRecord } from './aggregate';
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
  /** Plugs: who measured it. */
  brand?: PlugBrand;
}

export interface DaySplit {
  day: string;
  /** Linky total of the day; null: no meter reading that day. */
  linky: number | null;
  radiators: DaySource[];
  /** Sum of the radiators measured that day. */
  heating: number;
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
  /** Names of the sources not measured that day (counted inside the rest when the meter is there). */
  unmeasured: string[];
}

interface Room {
  id: string;
  name: string;
  category: string;
}

/** A record of the day is estimated when it, or one of the rooms it merges (vue foyer), is. */
const isEstimated = (r: DayRecord, estimated: Set<string>) => estimated.has(`${r.room}|${r.day}`) || !!r.parts?.some((p) => estimated.has(`${p.room}|${p.day}`));

function devices(rooms: Room[], cat: 'heating' | 'water_heater', recs: DayRecord[], estimated: Set<string>, stopped?: Map<string, string>): DaySource[] {
  return rooms
    .filter((r) => r.category === cat)
    .map((room) => {
      const rec = recs.find((r) => r.room === room.id && r.cat === cat);
      // a radiator switched off on purpose may still send days at 0: they are no reading (withoutIdleStops)
      const note = stopped?.get(room.id);
      if (note && !rec?.kwh) return { key: room.id, name: room.name, kwh: null, why: 'stopped' as const, note };
      if (!rec) return { key: room.id, name: room.name, kwh: null, why: 'absent' as const };
      if (isEstimated(rec, estimated)) return { key: room.id, name: room.name, kwh: null, why: 'estimated' as const };
      return { key: room.id, name: room.name, kwh: rec.kwh };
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
  /** Rooms switched off on purpose that day (stoppedIn), with what Pièces says of them. */
  stopped?: Map<string, string>;
}): DaySplit {
  const { day } = opts;
  const recs = opts.records.filter((r) => r.day === day);
  const radiators = devices(opts.rooms, 'heating', recs, opts.estimated, opts.stopped);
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
  const unmeasured = [...radiators, ...water, ...plugs].filter((d) => d.kwh === null && d.why !== 'stopped').map((d) => d.name);
  return { day, linky, radiators, heating, water, waterKwh, plugs, plugsKwh, rest, over, unmeasured };
}
