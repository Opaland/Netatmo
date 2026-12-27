// Mutation of 27/12/2026: no test put a lost day OUTSIDE the two periods compared, nor on their very
// bounds, so that the bounds of the rule could go without a red test. Constant uses, so that every
// expected figure is known by hand: heating 2 kWh per degree day, water 3 kWh a day.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, minusYears } from './aggregate';
import { type LostDays, type Weather, dju, verdict } from './analysis';
import { LOST_SHARE, longLosses, lostDaysIn, lostRoomDays, pairedRecords, readOnBoth, unreadDays } from './room-offline';
import { WOOD_ROOM } from './wood';

const FROM = '2025-11-01';
const TO = '2025-11-30';
const PF = minusYears(FROM);
const PT = minusYears(TO);
const span = (a: string, b: string) => {
  const out: string[] = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
};
const all = span('2024-09-01', '2025-12-31');
// a colder second autumn, so that « à climat égal » is not the plain average
const weather: Weather = new Map(all.map((d) => (d < '2025-09-01' ? [d, [6, 10, 8]] : [d, [1, 5, 3]])));
const day = (d: string): DayRecord[] => [
  { day: d, room: 'salon', cat: 'heating', kwh: 2 * dju(weather.get(d)!) },
  { day: d, room: 'ballon', cat: 'water_heater', kwh: 3 },
];
const archive = (gone: (room: string, d: string) => boolean = () => false) => all.flatMap(day).filter((r) => !gone(r.room, r.day));
const LAST = '2025-12-31';
const dates = (rs: DayRecord[], room: string) => rs.filter((r) => r.room === room).map((r) => r.day);

describe('a day lost outside the two periods changes nothing', () => {
  const outside = new Set(['2024-10-31', '2024-12-01', '2025-03-10', '2025-10-31', '2025-12-01']);
  const rs = archive((room, d) => room === 'salon' && outside.has(d));
  const lost = lostRoomDays(rs, LAST);
  it('the days are known lost, and none is in the periods', () => {
    expect(lost.get('salon')).toEqual(outside);
    expect(lostDaysIn(rs, lost, FROM, TO).size).toBe(0);
    expect(lostDaysIn(rs, lost, PF, PT).size).toBe(0);
  });
  it('nor in the pairs, the comparison of two years or the verdict', () => {
    expect(pairedRecords(rs, FROM, TO, lost).length).toBe(rs.length);
    expect(readOnBoth(rs, lost, FROM, TO)).toMatchObject({ days: 30, silent: new Set(), cut: new Set() });
    const v = verdict(rs, FROM, TO, weather, '2024-09-01', lost)!;
    expect(v).toEqual(verdict(archive(), FROM, TO, weather, '2024-09-01'));
    expect(v.missing).toBeUndefined();
  });
});

describe('a day lost on the first or the last day of a period counts', () => {
  for (const d of [FROM, TO, PF, PT])
    it(`${d} : le jour et son pendant sortent, l'attendu reste juste`, () => {
      const rs = archive((_room, x) => x === d);
      const lost = lostRoomDays(rs, LAST);
      const pair = d > '2025' ? [minusYears(d), d] : [d, `2025${d.slice(4)}`];
      const r = readOnBoth(rs, lost, FROM, TO);
      expect([...r.cut].sort()).toEqual(pair);
      expect(r.days).toBe(29);
      const kept = dates(pairedRecords(rs, FROM, TO, lost), 'salon');
      for (const x of pair) expect(kept).not.toContain(x);
      // the same use per degree day and per day: whatever the day lost, nothing changed
      const v = verdict(rs, FROM, TO, weather, '2024-09-01', lost)!;
      expect(v.climate).toBe(true);
      expect(v.pct).toBeCloseTo(0, 6);
      if (d > '2025') expect(v.missing).toBeCloseTo(2 * dju(weather.get(d)!) + 3, 6);
      else expect(v.missing).toBeUndefined();
    });
  it('without the weather, the days lost now are expected at the pace of the year before', () => {
    const rs = archive((_room, x) => x === '2025-11-10' || x === '2025-11-11');
    const v = verdict(rs, FROM, TO, null, '2024-09-01', lostRoomDays(rs, LAST))!;
    const perDay = 2 * dju(weather.get(PF)!) + 3;
    expect(v).toMatchObject({ climate: false });
    expect(v.expected).toBeCloseTo(28 * perDay, 6);
    expect(v.missing).toBeCloseTo(2 * perDay, 6);
  });
});

describe('the wood of the stove is no device read', () => {
  const wood = (d: string): DayRecord => ({ day: d, room: WOOD_ROOM, cat: 'heating', kwh: 5 });
  it('it makes no day read, and has no day lost', () => {
    const rs = [...archive((_r, d) => d === '2025-11-10'), wood('2025-11-10'), wood('2025-11-20')];
    expect([...unreadDays(rs, FROM, TO)]).toEqual(['2025-11-10']);
    expect(lostRoomDays(rs, LAST).has(WOOD_ROOM)).toBe(false);
  });
});

describe('a room silent for exactly a tenth of a period stays, one more day and it leaves', () => {
  const silent = (n: number): LostDays => new Map([['salon', new Set(span(TO, TO).concat(span(FROM, addDays(FROM, n - 2))))]]);
  const others = archive(); // the water heater was read: the days are the room's own
  it('three days of thirty, then four, bounds included', () => {
    expect(LOST_SHARE * 30).toBe(3);
    expect(longLosses(others, silent(3), FROM, TO)).toEqual(new Set());
    expect(longLosses(others, silent(4), FROM, TO)).toEqual(new Set(['salon']));
  });
  it('and it is named only when it was read in one of the two periods', () => {
    const gone = archive((room, d) => room === 'salon' && d > '2024-10-31');
    expect(longLosses(gone, lostRoomDays(gone, LAST), FROM, TO)).toEqual(new Set());
  });
});

describe('the earlier side counts as much as this year', () => {
  it('a room silent for long a year ago leaves the comparison, and is named', () => {
    const rs = archive((room, d) => room === 'salon' && d >= '2024-11-05' && d <= '2024-11-12');
    const lost = lostRoomDays(rs, LAST);
    expect(longLosses(rs, lost, FROM, TO)).toEqual(new Set(['salon']));
    expect(readOnBoth(rs, lost, FROM, TO)).toMatchObject({ silent: new Set(['salon']), cut: new Set(), days: 30 });
  });
  it('February 29th has no pair: lost, it goes alone, and February 28th stays', () => {
    const feb = span('2027-02-01', '2028-03-31').flatMap((d): DayRecord[] => [{ day: d, room: 'salon', cat: 'heating', kwh: 5 }]);
    const without = feb.filter((r) => r.day !== '2028-02-29');
    const r = readOnBoth(without, lostRoomDays(without, '2028-03-31'), '2028-02-01', '2028-02-29');
    expect([...r.cut]).toEqual(['2028-02-29']);
    expect(r.days).toBe(28);
  });
});

describe('two rooms switched off on purpose on different days', () => {
  it('each loses its days up to its own stop, and none after', () => {
    const rs = archive((room, d) => d >= (room === 'salon' ? '2025-06-01' : '2025-08-01') || d === '2025-05-10' || d === '2025-07-10');
    const lost = lostRoomDays(rs, LAST, [{ room: 'ballon', from: '2025-08-01' }, { room: 'salon', from: '2025-06-01' }]);
    expect(lost.get('salon')).toEqual(new Set(['2025-05-10']));
    expect(lost.get('ballon')).toEqual(new Set(['2025-05-10', '2025-07-10']));
  });
});

describe('a day without a temperature', () => {
  it('its heating is expected as it was, its hot water once only', () => {
    const cold = new Map(weather);
    cold.delete('2025-11-15');
    const v = verdict(archive(), FROM, TO, cold, '2024-09-01')!;
    expect(v.climate).toBe(true);
    expect(v.expected).toBeCloseTo(v.actual, 6);
  });
});
