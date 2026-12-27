import { describe, expect, it } from 'vitest';
import { breakdown } from './breakdown';
import { MAX_APPLIANCES, MAX_ROOMS, ROW, flowChart, ribbons } from './flow';

const days = ['2026-01-01', '2026-01-02'];
const flat = (v: number) => new Map(days.map((d) => [d, v]));
const split = (o: Partial<Parameters<typeof breakdown>[0]> = {}) =>
  breakdown({ days, linky: flat(30), heating: flat(15), water: flat(5), plugs: [], declared: [{ name: 'Box', watts: 10, hours: 24 }], talonWatts: 100, ...o });

describe('« Où va l’électricité » (#807)', () => {
  it('every kWh of the meter goes somewhere, once', () => {
    const c = flowChart(split(), [
      { id: 'a', name: 'Salon', kwh: 20 },
      { id: 'b', name: 'Bureau', kwh: 10 },
    ]);
    expect(c.total).toBe(60);
    expect(c.over).toBe(0);
    expect(c.flows.map((f) => f.name)).toEqual(['Salon', 'Bureau', 'Eau chaude', 'Box', 'Veille', 'Non attribué']);
    expect(c.flows.reduce((s, f) => s + f.kwh, 0)).toBeCloseTo(60, 6);
    expect(c.flows.reduce((s, f) => s + f.pct, 0)).toBeCloseTo(100, 6);
  });

  it('the heating of a room no longer listed is said, never dropped', () => {
    const c = flowChart(split(), [{ id: 'a', name: 'Salon', kwh: 20 }]);
    expect(c.flows.find((f) => f.key === 'gone')).toMatchObject({ name: 'Pièces retirées', kwh: 10 });
  });

  it('beyond the rows of a group, the smallest ones share one', () => {
    const rooms = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, name: `Pièce ${i}`, kwh: 30 / 9 + (i - 4) / 10 }));
    const declared = Array.from({ length: 7 }, (_, i) => ({ name: `Appareil ${i}`, watts: 5 + i, hours: 24 }));
    const c = flowChart(split({ declared }), rooms);
    const heat = c.flows.filter((f) => f.kind === 'heating');
    expect(heat).toHaveLength(MAX_ROOMS);
    expect(heat[0].name).toBe('Pièce 8');
    expect(heat.at(-1)).toMatchObject({ name: '4 autres pièces', merged: 4 });
    expect(heat.reduce((s, f) => s + f.kwh, 0)).toBeCloseTo(30, 6);
    expect(c.flows.filter((f) => f.kind === 'appliance')).toHaveLength(MAX_APPLIANCES);
  });

  it('a source at 0 has no row; sources beyond the meter are said and still make 100 %', () => {
    const c = flowChart(split({ water: flat(0), heating: flat(40) }), [{ id: 'a', name: 'Salon', kwh: 80 }]);
    expect(c.flows.some((f) => f.kind === 'water')).toBe(false);
    expect(c.over).toBeGreaterThan(20);
    expect(c.flows.reduce((s, f) => s + f.pct, 0)).toBeCloseTo(100, 6);
  });
});

describe('ribbons', () => {
  const ends = (p: string) => {
    const v = p.match(/-?[\d.]+/g)!.map(Number);
    return { from: v[1], to: v[7], bottom: v[8] };
  };
  it('each ribbon ends in the middle of its row, as thick as its share, and the bar is their stack', () => {
    const { bar, paths } = ribbons([{ pct: 50 }, { pct: 30 }, { pct: 20 }]);
    const e = paths.map(ends);
    e.forEach((x, i) => expect((x.to + x.bottom) / 2).toBeCloseTo((i + 0.5) * ROW, 1));
    expect((e[0].bottom - e[0].to) / (e[2].bottom - e[2].to)).toBeCloseTo(2.5, 1);
    expect(e[0].bottom - e[0].to).toBeLessThan(ROW);
    expect(e[0].from).toBeCloseTo(bar.y, 1);
    expect(bar.y + bar.h).toBeLessThanOrEqual(3 * ROW);
  });
  it('one destination alone fits, a tiny one is still drawn, none draws nothing', () => {
    const one = ribbons([{ pct: 100 }]);
    expect(one.bar.h).toBeLessThanOrEqual(ROW);
    const e = ends(ribbons([{ pct: 99.99 }, { pct: 0.01 }]).paths[1]);
    expect(e.bottom - e.to).toBeGreaterThan(1);
    expect(ribbons([]).paths).toEqual([]);
  });
});
