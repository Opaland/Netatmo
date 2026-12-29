// Days the meter was not read: the bill and its projection stay those of the same home without the hole.
// Seen red with the average of the other days (the rule before): 1 551 € told for 1 958 €.
import { describe, expect, it } from 'vitest';
import { addDays, dayOfYear } from './aggregate';
import { type BillProjection, projectBill } from './bill';
import { missedMeter, missedWords, pairedPace } from './meter-gaps';

type Hole = [string, string];
/** A home of 12 kWh a day in summer, 50 in mid January; `k`: 2026 against the years before. */
const season = (day: string) => 12 + 38 * Math.max(0, Math.cos(((dayOfYear(`2025${day.slice(4)}`) - 15) / 365) * 2 * Math.PI));
function meter(k: number, last: string, holes: Hole[] = [], first = '2023-01-01'): Map<string, number> {
  const m = new Map<string, number>();
  for (let d = first; d <= last; d = addDays(d, 1)) if (!holes.some(([a, b]) => d >= a && d <= b)) m.set(d, season(d) * (d >= '2026' ? k : 1));
  return m;
}
const project = (linky: Map<string, number>, last: string) =>
  projectBill({ from: '2026-01-01', end: '2026-12-31' }, last, {
    linky,
    heat: new Map(),
    water: new Map(),
    priceAt: () => ({ from: '2000-01-01', to: null, kva: 9, fixedYear: 200, hc: 0.2, hp: 0.2 }),
    offShare: 0,
  }) as BillProjection;

describe('jours de compteur perdus : la facture ne bouge pas', () => {
  const HOLES: [string, Hole[]][] = [
    ['vingt jours de janvier', [['2026-01-05', '2026-01-24']]],
    ['quarante-cinq jours d’hiver', [['2026-01-05', '2026-02-18']]],
    ['quarante-cinq jours d’été', [['2026-07-01', '2026-08-14']]],
    ['vingt jours de janvier, l’année d’avant', [['2025-01-05', '2025-01-24']]],
    ['deux trous qui ne se recouvrent pas', [['2026-01-20', '2026-02-10'], ['2025-02-05', '2025-02-20']]],
  ];
  for (const k of [0.8, 1, 1.2])
    for (const [name, holes] of HOLES)
      it(`${name}, rythme ${k}`, () => {
        const whole = project(meter(k, '2026-09-30'), '2026-09-30');
        const holed = project(meter(k, '2026-09-30', holes), '2026-09-30');
        expect(holed.ratio).toBeCloseTo(k, 6);
        expect(Math.abs(holed.total - whole.total)).toBeLessThan(whole.total * 0.005);
      });

  it('la première année, sans année précédente : la moyenne des autres jours, dite', () => {
    const l = meter(1, '2026-06-30', [['2026-06-01', '2026-06-04']], '2026-01-01');
    const m = missedMeter((d) => l.get(d), '2026-05-01', '2026-06-30');
    const read = [...l].filter(([d]) => d >= '2026-05-01');
    expect(m.kwh).toBeCloseTo((4 * read.reduce((s, [, v]) => s + v, 0)) / read.length, 9);
    expect(missedWords(m)).toBe('comptés à la moyenne des autres jours');
  });

  it('un logement vidé : ses jours perdus ne coûtent rien non plus', () => {
    const l = meter(1, '2026-03-31', [['2026-02-01', '2026-02-28']]);
    for (const k of [0, 0.03]) {
      for (const d of l.keys()) if (d >= '2026-01-01') l.set(d, season(d) * k);
      const m = missedMeter((d) => l.get(d), '2026-01-01', '2026-03-31');
      let truth = 0;
      for (let d = '2026-02-01'; d <= '2026-02-28'; d = addDays(d, 1)) truth += season(d) * k;
      expect(Math.abs(m.kwh - truth)).toBeLessThan(0.5);
    }
  });

  it('un logement vide l’an dernier : le rythme des jours perdus est plafonné comme celui de la projection (#1219)', () => {
    const l = new Map<string, number>();
    // last year: empty (1 kWh a day) but for the five days lost this year, 20 kWh a day; this year: 20 every day
    const lost = (d: string) => d.slice(5) >= '02-20' && d.slice(5) <= '02-24';
    for (let d = '2025-01-01'; d <= '2025-04-30'; d = addDays(d, 1)) l.set(d, d >= '2025-02-17' && d <= '2025-02-27' ? 20 : 1);
    for (let d = '2026-01-01'; d <= '2026-02-28'; d = addDays(d, 1)) if (!lost(d)) l.set(d, 20);
    const m = missedMeter((d) => l.get(d), '2026-01-01', '2026-02-28');
    expect(m).toMatchObject({ days: 5, asYearBefore: 5 });
    expect(m.kwh).toBeCloseTo(5 * 20 * 2, 6); // 643 kWh without the ceiling, 100 used
  });

  it('dit comment chaque jour est compté', () => {
    expect(missedWords({ days: 1, kwh: 0, asYearBefore: 1 })).toBe('compté comme les mêmes jours d’une année passée, au rythme des jours relevés');
    expect(missedWords({ days: 5, kwh: 0, asYearBefore: 3 })).toBe('comptés comme les mêmes jours d’une année passée, au rythme des jours relevés (3), ou à la moyenne des autres jours (2)');
  });

  it('pas de rythme sous sept jours relevés les deux années', () => {
    const l = meter(1.2, '2026-01-31', [['2025-01-07', '2025-01-31']]);
    expect(pairedPace((d) => l.get(d), '2026-01-01', '2026-01-31')).toBeNull();
    l.set('2025-01-07', season('2025-01-07'));
    expect(pairedPace((d) => l.get(d), '2026-01-01', '2026-01-31')).toBeCloseTo(1.2, 6);
  });
});
