// #1173: the average month of « à climat égal » does not move while the running month ends.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays } from './aggregate';
import { type Weather, climateMonthly, monthlyDju } from './analysis';

/** 10 DJ a day, from 1 December 2024 to `to`. */
const cold = (to: string): Weather => {
  const w: Weather = new Map();
  for (let d = '2024-12-01'; d <= to; d = addDays(d, 1)) w.set(d, [8, 8, 8]);
  return w;
};

describe('monthlyDju : le mois en cours', () => {
  it.each(['2026-01-27', '2026-01-28', '2026-01-30', '2026-01-31'])('au %s, janvier moyen reste à 310', (last) => {
    expect(monthlyDju(cold(last)).normal[0]).toBeCloseTo(310, 9);
  });
  it('compte dès qu’il est fini, avec ce qu’il a de froid', () => {
    const w = cold('2026-01-31');
    for (const d of w.keys()) if (d >= '2026-01-01') w.set(d, [-2, -2, -2]); // 20 DJ a day
    expect(monthlyDju(new Map([...w].filter(([d]) => d <= '2026-01-30'))).normal[0]).toBeCloseTo(310, 9);
    expect(monthlyDju(w).normal[0]).toBeCloseTo((310 + 620) / 2, 9);
  });
  it('un février de 28 jours est fini le 28, un février bissextile le 29', () => {
    const feb = (to: string) => monthlyDju(new Map([...cold(to)].filter(([d]) => d >= to.slice(0, 8)))).normal[1];
    expect(feb('2026-02-28')).toBeCloseTo(280, 9);
    expect(feb('2028-02-28')).toBe(0);
    expect(feb('2028-02-29')).toBeCloseTo(290, 9);
  });
  it('un mois passé avec 28 jours de météo reste compté, même si la météo s’arrête là', () => {
    const w = new Map([...cold('2026-01-28')].filter(([d]) => d >= '2026-01-01'));
    expect(monthlyDju(w, '2026-01-28').normal[0]).toBe(0);
    expect(monthlyDju(w, '2026-01-31').normal[0]).toBeCloseTo(280, 9);
    expect(monthlyDju(w, '2026-03-10').normal[0]).toBeCloseTo(280, 9);
  });
  it('chauffage et météo constants : janvier 2025 à climat égal ne bouge pas d’un jour à l’autre', () => {
    const seen = ['2026-01-27', '2026-01-28', '2026-01-29', '2026-01-30', '2026-01-31', '2026-02-01'].map((last) => {
      const records: DayRecord[] = [...cold(last).keys()].map((day) => ({ day, room: 'a', cat: 'heating', kwh: 20 }));
      return climateMonthly(records, cold(addDays(last, 1)), last).get(2025)![0]!;
    });
    for (const v of seen) expect(v).toBeCloseTo(620, 6);
  });
  it('la météo s’arrête un 28, les relevés continuent : le mois passé compte dans la normale', () => {
    const last = '2026-03-10';
    const w = new Map([...cold('2026-01-28')].map(([d]) => [d, d < '2026-01-01' ? [8, 8, 8] : [-2, -2, -2]] as [string, [number, number, number]]));
    const records: DayRecord[] = [...cold(last).keys()].map((day) => ({ day, room: 'a', cat: 'heating', kwh: 20 }));
    // average January: (310 + 28 × 20) / 2 = 435 DJ, against the 310 of January 2025
    expect(climateMonthly(records, w, last).get(2025)![0]).toBeCloseTo((620 * 435) / 310, 6);
  });
});
