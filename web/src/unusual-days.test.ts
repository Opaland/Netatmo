// #725: one rule for the unusual days. The collector (collector/unusual.py) alerts the household the
// day after; the app shows the day. Both sides are held to the same cases (AGENTS.md §5):
// tests/test_jour_inhabituel.py reads this same file.
import { describe, expect, it } from 'vitest';
import raw from './__fixtures__/unusual-days.json';
import { type Meta, toRecords } from './aggregate';
import { type Weather, anomalies, roomGaps, shownExpected, shownGap } from './analysis';
import { ACTIVE_ROOM_DAYS, lateRoomDays, notJudged } from './checks';
import { cutCausesOf } from './incidents';
import { homeAwayHours } from './away';
import type { DevicesDoc } from './devices';
import type { RoomState } from './windows';

interface Case {
  name: string;
  rooms: { id: string; category: string }[];
  daily: Record<string, Record<string, number>>;
  weather: Record<string, [number, number, number]>;
  estimated: Record<string, Record<string, number>>;
  gateway: DevicesDoc['gateway'] | null;
  not_judged: string[];
  unusual: { day: string; kwh: number; expected: number; z: number }[];
  room_gaps: Record<string, { room: string; kwh: number; expected: number }[]>; // #720
}
const vector = raw as unknown as {
  cases: Case[];
  shown_gaps: { kwh: number; expected: number; shown_expected: number; shown_gap: number }[]; // #782
  active_room_days: number;
  away: { rooms: RoomState['rooms']; hours: Record<string, number> };
};

const recordsOf = (c: Case) => toRecords({ rooms: c.rooms } as unknown as Meta, { '2025': c.daily });
const weatherOf = (c: Case): Weather => new Map(Object.entries(c.weather));

function judge(c: Case) {
  const records = recordsOf(c);
  const estimated = new Set<string>();
  for (const [room, days] of Object.entries(c.estimated)) for (const d of Object.keys(days)) estimated.add(`${room}|${d}`);
  const last = records.reduce((a, r) => (r.day > a ? r.day : a), '');
  const cuts = cutCausesOf({ gateway: c.gateway ?? undefined } as DevicesDoc).keys();
  const out = notJudged(records, estimated, cuts, '0000-01-01', last);
  return { out, list: anomalies(records, weatherOf(c), out) };
}

describe('jours inhabituels : la règle de l’appli et celle du collecteur (unusual-days.json)', () => {
  for (const c of vector.cases) {
    it(`${c.name} : mêmes jours écartés`, () => {
      expect([...judge(c).out].sort()).toEqual(c.not_judged);
    });
    it(`${c.name} : mêmes jours inhabituels, mêmes écarts`, () => {
      const { list } = judge(c);
      expect(list.map((a) => a.day)).toEqual(c.unusual.map((a) => a.day));
      list.forEach((a, i) => {
        const e = c.unusual[i];
        expect(a.kwh).toBeCloseTo(e.kwh, 5);
        expect(a.expected).toBeCloseTo(e.expected, 5);
        expect(a.z).toBeCloseTo(e.z, 5);
      });
    });
  }

  for (const c of vector.cases)
    it(`${c.name} : mêmes écarts par pièce que le collecteur (#720)`, () => {
      const { out } = judge(c);
      expect(Object.keys(c.room_gaps).length).toBeGreaterThan(1);
      for (const [day, want] of Object.entries(c.room_gaps)) {
        const got = roomGaps(recordsOf(c), weatherOf(c), day, out);
        expect(got.map((g) => g.room), day).toEqual(want.map((g) => g.room));
        got.forEach((g, i) => {
          expect(g.kwh).toBeCloseTo(want[i].kwh, 5);
          expect(g.expected).toBeCloseTo(want[i].expected, 5);
        });
      }
    });

  it('le vecteur a des jours inhabituels des deux sens et des jours écartés de chaque sorte', () => {
    // a vector without them would hold nothing (AGENTS.md §4)
    const all = vector.cases.flatMap((c) => c.unusual);
    expect(all.some((a) => a.z > 0) && all.some((a) => a.z < 0)).toBe(true);
    expect(vector.cases[0].not_judged.length).toBeGreaterThanOrEqual(6);
  });

  it('la pièce qui s’écarte : celle du pic, du bon signe, et elle seule loin de son habitude', () => {
    const c = vector.cases[0];
    const records = recordsOf(c);
    const weather = weatherOf(c);
    const { out } = judge(c);
    const up = roomGaps(records, weather, '2025-11-20', out);
    expect(up[0].room).toBe('r-salon');
    expect(up[0].kwh - up[0].expected).toBeGreaterThan(8); // the 12 kWh added to the living room
    expect(Math.abs(up[1].kwh - up[1].expected)).toBeLessThan(3);
    expect(up.map((g) => g.room)).not.toContain('r-eau'); // heating rooms only
    expect(roomGaps(records, weather, '2025-12-22', out)[0].room).toBe('r-inconnue');
    const down = roomGaps(records, weather, '2025-12-10', out);
    expect(down.slice(0, 2).every((g) => g.kwh === 0 && g.expected > 3)).toBe(true);
    expect(roomGaps(records, weather, '2030-01-01', out)).toEqual([]); // no weather: nothing said
  });

  it('M2 : une pièce de chauffage en retard laisse son jour non jugé, la même fenêtre que le collecteur', () => {
    expect(ACTIVE_ROOM_DAYS).toBe(vector.active_room_days);
    const c = vector.cases.find((x) => x.name.includes('(M2)'))!;
    const records = recordsOf(c);
    const last = records.reduce((a, r) => (r.day > a ? r.day : a), '');
    expect(c.daily['r-b'][last]).toBeUndefined(); // the late room has no value on the last day
    expect(judge(c).out.has(last)).toBe(true);
    // without the late-room days, that last day would pass for unusual « en dessous »
    const late = lateRoomDays(records, '0000-01-01', last);
    const rest = new Set([...judge(c).out].filter((d) => !late.has(d)));
    expect(anomalies(records, weatherOf(c), rest).some((a) => a.day === last && a.z < 0)).toBe(true);
  });

  it('#782 (L1) : l’écart dit contre l’attendu borné à 0, le même que le collecteur', () => {
    expect(vector.shown_gaps.some((c) => c.expected < 0)).toBe(true); // without it, the vector holds nothing
    for (const c of vector.shown_gaps) {
      expect(shownExpected(c)).toBeCloseTo(c.shown_expected, 9);
      expect(shownGap(c)).toBeCloseTo(c.shown_gap, 9);
    }
  });

  it('heures d’absence du logement : mêmes heures', () => {
    const hours = homeAwayHours({ rooms: vector.away.rooms } as RoomState);
    expect(Object.fromEntries(hours)).toEqual(vector.away.hours);
  });
});
