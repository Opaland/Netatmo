// #771 « Ma journée »: the split of one day, on a made-up home (two radiators, a water heater, two
// Meross plugs and a Shelly plug, a meter).
import { describe, expect, it } from 'vitest';
import type { DayRecord } from './aggregate';
import type { Plug } from './breakdown';
import { DAY_TOLERANCE_KWH, daySplit } from './journee';

const DAY = '2026-12-01';
const rooms = [
  { id: 'r-salon', name: 'Salon', category: 'heating' },
  { id: 'r-bureau', name: 'Bureau', category: 'heating' },
  { id: 'r-ce', name: 'Chauffe-eau', category: 'water_heater' },
  { id: 'r-cave', name: 'Cave', category: 'ignore' },
];
const rec = (room: string, cat: DayRecord['cat'], kwh: number, day = DAY): DayRecord => ({ day, room, cat, kwh });
const records = [rec('r-salon', 'heating', 9.4), rec('r-bureau', 'heating', 3.15), rec('r-ce', 'water_heater', 4.2), rec('r-salon', 'heating', 50, '2026-11-30')];
const plug = (key: string, name: string, days: Record<string, number>, brand?: 'meross'): Plug => ({ key, name, daily: new Map(Object.entries(days)), ...(brand ? { brand } : {}) });
const plugs = [
  plug('m0', 'Lave-linge', { [DAY]: 1.35, '2026-11-30': 9 }, 'meross'),
  plug('m1', 'Congélateur', { '2026-11-30': 0.8 }, 'meross'), // offline on the day
  plug('p0', 'Réfrigérateur', { [DAY]: 0.62 }),
];
const linky = new Map([
  [DAY, 24.05],
  ['2026-11-30', 80],
]);
const base = { day: DAY, linky, records, rooms, estimated: new Set<string>(), plugs };

describe('#771 daySplit', () => {
  it('the lines plus the rest give the Linky total, to 0.1 kWh', () => {
    const s = daySplit(base);
    const lines = [...s.radiators, ...s.water, ...s.plugs].reduce((t, d) => t + (d.kwh ?? 0), 0);
    expect(Math.abs(lines + s.rest! - s.linky!)).toBeLessThanOrEqual(DAY_TOLERANCE_KWH);
    expect(s.linky).toBe(24.05);
    expect(s.heating).toBeCloseTo(12.55, 6);
    expect(s.waterKwh).toBeCloseTo(4.2, 6);
    expect(s.plugsKwh).toBeCloseTo(1.97, 6);
    expect(s.rest).toBeCloseTo(24.05 - 12.55 - 4.2 - 1.97, 6);
    expect(s.over).toBe(0);
    // each source under its name, the other days left out
    expect(s.radiators.map((r) => [r.name, r.kwh])).toEqual([
      ['Salon', 9.4],
      ['Bureau', 3.15],
    ]);
    expect(s.plugs.find((p) => p.key === 'p0')?.brand).toBe('shelly');
    expect(s.plugs.find((p) => p.key === 'm0')?.brand).toBe('meross');
  });

  it('m-6: a radiator switched off on purpose says since when, and is no source that failed to report', () => {
    const stopped = new Map([['r-bureau', 'arrêté depuis le 14 oct. 2025 (poêle)']]);
    for (const list of [records.filter((r) => r.room !== 'r-bureau'), records.map((r) => (r.room === 'r-bureau' ? { ...r, kwh: 0 } : r))]) {
      const s = daySplit({ ...base, records: list, stopped });
      expect(s.radiators.find((r) => r.key === 'r-bureau')).toMatchObject({ kwh: null, why: 'stopped', note: 'arrêté depuis le 14 oct. 2025 (poêle)' });
      expect(s.unmeasured).toEqual(['Congélateur']);
    }
    // a day it heated all the same is a reading
    expect(daySplit({ ...base, stopped }).radiators.find((r) => r.key === 'r-bureau')!.kwh).toBe(3.15);
  });

  it('a plug without a reading that day is not measured (null), never 0, and named', () => {
    const s = daySplit(base);
    const off = s.plugs.find((p) => p.key === 'm1')!;
    expect(off.kwh).toBeNull();
    expect(off.why).toBe('absent');
    expect(s.unmeasured).toEqual(['Congélateur']);
    // a plug named by the collector without any day, too
    const silent = daySplit({ ...base, silent: ['Four'] });
    expect(silent.plugs.at(-1)).toMatchObject({ name: 'Four', kwh: null });
    expect(silent.unmeasured).toContain('Four');
  });

  it('a radiator without a record, or with an estimated day, is not measured, and stays inside the rest', () => {
    const noBureau = daySplit({ ...base, records: records.filter((r) => r.room !== 'r-bureau') });
    expect(noBureau.radiators[1]).toMatchObject({ name: 'Bureau', kwh: null, why: 'absent' });
    expect(noBureau.rest).toBeCloseTo(24.05 - 9.4 - 4.2 - 1.97, 6);
    const est = daySplit({ ...base, estimated: new Set([`r-salon|${DAY}`]) });
    expect(est.radiators[0]).toMatchObject({ name: 'Salon', kwh: null, why: 'estimated' });
    expect(est.heating).toBeCloseTo(3.15, 6);
    // a merged « Chambres » record (vue foyer) is estimated when one of its rooms is
    const merged: DayRecord = { day: DAY, room: 'r-salon', cat: 'heating', kwh: 9.4, parts: [rec('r-a', 'heating', 9.4)] };
    const grouped = { roomMap: new Map([['r-a', 'r-salon']]), nameOf: () => 'Salon (en partie)' };
    const est2 = daySplit({ ...base, records: [merged, ...records.slice(1)], estimated: new Set([`r-a|${DAY}`]), grouped });
    expect(est2.radiators[0].kwh).toBeNull();
  });

  it('no meter reading that day: the total and the rest are not measured, the devices still shown', () => {
    const s = daySplit({ ...base, linky: new Map([['2026-11-30', 80]]) });
    expect(s.linky).toBeNull();
    expect(s.rest).toBeNull();
    expect(s.heating).toBeCloseTo(12.55, 6);
  });

  it('the devices beyond the meter: the rest is 0, never negative, and the gap is kept', () => {
    const s = daySplit({ ...base, linky: new Map([[DAY, 15]]) });
    expect(s.rest).toBe(0);
    expect(s.over).toBeCloseTo(12.55 + 4.2 + 1.97 - 15, 6);
  });

  it('a radiator measured at 0 kWh is measured (stopped, not missing)', () => {
    const s = daySplit({ ...base, records: [rec('r-salon', 'heating', 0), ...records.slice(1)] });
    expect(s.radiators[0]).toEqual({ key: 'r-salon', name: 'Salon', kwh: 0 });
    expect(s.unmeasured).toEqual(['Congélateur']);
  });
});
