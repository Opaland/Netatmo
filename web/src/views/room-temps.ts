// The temperature of a room, one rule for every screen: the station module linked to it, else the
// probe of its radiator (Pièces, its table, the page of a room).
import { activeRooms, ds, state } from '../app';
import { effectiveMapping } from '../comfort';

export const heatedRooms = () => activeRooms().filter((r) => r.category === 'heating');
/** Links in force: saved choices, else the suggestion by name (comfort.ts). */
export function links(): Map<string, string> {
  const st = ds!.station;
  return st ? effectiveMapping(heatedRooms(), st.modules, state.roomModuleMap) : new Map();
}
/** Station module linked to a heated room (saved choice, or the suggestion by name). */
export function stationKey(id: string): string | undefined {
  return links().get(id);
}

/** Daily mean temperature of a room: the station when a module is linked, else the radiator probe. */
export function measured(id: string): { days: Map<string, number | null>; source: 'station' | 'radiator' } {
  const k = stationKey(id);
  const daily = k ? ds!.station!.daily[k] : undefined;
  if (k && daily) return { days: new Map(Object.entries(daily).map(([d, v]) => [d, v[2]])), source: 'station' };
  return { days: new Map([...(ds!.temps.get(id) ?? [])].map(([d, v]) => [d, v[0]])), source: 'radiator' };
}
