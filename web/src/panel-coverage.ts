// #349 (second slice): « couverture de mesure ». A circuit is measured when an Intuis reading stands
// for it: a radiator circuit whose room is heated, or the water heater's circuit, the room having been
// read in the last 12 months of the meter. A plug measures an appliance, not a circuit: nothing in the
// data links one to a breaker, so none is counted. The share of the meter is measured, never
// estimated: the kWh of those rooms over the days the meter and each of them were read. Pure, no DOM.
import { type Category, type DayRecord, addDays, minusYears } from './aggregate';
import type { Breaker, Panel } from './panel';

export interface Circuit extends Breaker {
  /** Where it is: « tableau 1, rangée 2, disjoncteur 3 ». */
  where: string;
}
export interface Share {
  from: string;
  to: string;
  /** Days of the period, and those compared. */
  total: number;
  days: number;
  kwh: number;
  linky: number;
}
export interface Coverage {
  measured: (Omit<Circuit, 'room'> & { room: string })[];
  /** By rating, the unrated last; `silent`: the linked room, never read in the period. */
  unmeasured: (Circuit & { silent: string })[];
  /** Or why no number: no meter, no measured circuit, under half the days, more than the meter. */
  share: Share | 'no-meter' | 'nothing' | 'short' | 'incoherent';
}

const SUPPLY: Partial<Record<Category, Breaker['use']>> = { heating: 'radiateur', water_heater: 'chauffe-eau' };

export function coverageOf(o: {
  panel: Panel | null;
  rooms: { id: string; name: string; category: Category }[];
  records: DayRecord[];
  linky: Map<string, number>;
  estimated: Set<string>;
}): Coverage | null {
  const circuits: Circuit[] = (o.panel?.boards ?? []).flatMap((board, b) =>
    board.rows.flatMap((row, r) => row.breakers.map((c, i) => ({ ...c, where: `${board.name || `tableau ${b + 1}`}, rangée ${r + 1}, disjoncteur ${i + 1}` }))),
  );
  if (!circuits.length) return null;
  const to = [...o.linky.keys()].reduce((a, d) => (d > a ? d : a), '');
  const from = to && addDays(minusYears(to), 1);
  // without a meter, any reading says that a room is measured
  const inPeriod = (d: string) => !to || (d >= from && d <= to);
  const read = new Map<string, Map<string, number>>(); // room -> day -> kWh, real readings only
  for (const r of o.records) {
    if (!inPeriod(r.day) || o.estimated.has(`${r.room}|${r.day}`)) continue;
    let days = read.get(r.room);
    if (!days) read.set(r.room, (days = new Map()));
    days.set(r.day, r.kwh);
  }
  const measured: Coverage['measured'] = [];
  const unmeasured: Coverage['unmeasured'] = [];
  const counted = new Set<string>();
  for (const c of circuits) {
    const room = o.rooms.find((r) => r.id === c.room && SUPPLY[r.category] === c.use);
    if (room && read.has(room.id)) {
      counted.add(room.id);
      measured.push({ ...c, room: room.name });
    } else unmeasured.push({ ...c, silent: room?.name ?? '' });
  }
  unmeasured.sort((a, b) => b.amps - a.amps);
  return { measured, unmeasured, share: shareOf(o.linky, [...counted].map((id) => read.get(id)!), from, to) };
}

function shareOf(linky: Map<string, number>, rooms: Map<string, number>[], from: string, to: string): Coverage['share'] {
  if (!to) return 'no-meter';
  if (!rooms.length) return 'nothing';
  const s: Share = { from, to, total: 0, days: 0, kwh: 0, linky: 0 };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    s.total++;
    const meter = linky.get(d);
    if (meter === undefined || !rooms.every((r) => r.has(d))) continue;
    s.days++;
    s.linky += meter;
    for (const r of rooms) s.kwh += r.get(d)!;
  }
  // the threshold of the home bill (D151): no figure under half the days
  if (s.days * 2 < s.total) return 'short';
  return s.linky > 0 && s.kwh <= s.linky ? s : 'incoherent';
}
