import { describe, expect, it } from 'vitest';
import { breakdown } from './breakdown';
import { MAX_APPLIANCES, MAX_ROOMS, ROW, flowChart, flowSentence, measuredNote, ribbons } from './flow';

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
    return { from: v[1], to: v[7], bottom: v[8], fromBottom: v.at(-1)! };
  };
  it('each ribbon ends in the middle of its row, as thick as its share, and the bar is their stack', () => {
    const { bar, paths } = ribbons([{ pct: 50 }, { pct: 30 }, { pct: 20 }]);
    const e = paths.map(ends);
    e.forEach((x, i) => expect((x.to + x.bottom) / 2).toBeCloseTo((i + 0.5) * ROW, 1));
    expect((e[0].bottom - e[0].to) / (e[2].bottom - e[2].to)).toBeCloseTo(2.5, 1);
    expect(e[0].bottom - e[0].to).toBeLessThan(ROW);
    // on the side of the meter they follow each other, from the top of the bar to its foot
    expect(e[0].from).toBeCloseTo(bar.y, 1);
    for (const i of [0, 1]) expect(e[i + 1].from).toBeCloseTo(e[i].fromBottom, 1);
    expect(e[2].fromBottom).toBeCloseTo(bar.y + bar.h, 1);
    e.forEach((x) => expect(x.fromBottom - x.from).toBeCloseTo(x.bottom - x.to, 1));
    expect(bar.y).toBeGreaterThanOrEqual(0);
  });
  it('one destination alone fits, a tiny one is still drawn, none draws nothing', () => {
    const one = ribbons([{ pct: 100 }]);
    expect(one.bar.h).toBeLessThanOrEqual(ROW);
    const e = ends(ribbons([{ pct: 99.99 }, { pct: 0.01 }]).paths[1]);
    expect(e.bottom - e.to).toBeGreaterThan(1);
    expect(ribbons([]).paths).toEqual([]);
  });
});

describe('what the page says', () => {
  const nb = (t: string | null) => t?.replace(/\u00a0/g, ' ') ?? null;
  const f = (kind: 'heating' | 'water' | 'appliance' | 'standby' | 'other', kwh: number) => ({ kind, kwh });
  it('the shares of the sentence make 100 and agree with « Part des usages »', () => {
    const t = nb(flowSentence([f('heating', 48.7), f('water', 15), f('appliance', 32.7), f('other', 3.6)], true))!;
    expect(t).toMatch(/^49 % au chauffage, 15 % à l’eau chaude, 32 % aux appareils suivis\. Le reste, 4 %,/);
    expect([...t.matchAll(/(\d+) %/g)].reduce((s, m) => s + Number(m[1]), 0)).toBe(100);
    expect(t).not.toContain('veille');
  });
  it('without a load curve, what is left may be the standby', () => {
    expect(flowSentence([f('heating', 60), f('other', 40)], false)).toContain('la veille, que seule la courbe de charge permet d’estimer');
    expect(nb(flowSentence([f('heating', 100)], false))).toBe('100 % au chauffage.');
  });
  it('an estimate is never given as a measure', () => {
    const plug = (measuredDays: number, brand?: 'meross') => ({ name: 'P', kind: 'plug' as const, kwh: 1, watts: 1, permanent: false, measuredDays, ...(brand ? { brand } : {}) });
    expect(measuredNote({ parts: [plug(30)] }, 365)).toBe('estimé, 30 jours mesurés sur 365');
    expect(measuredNote({ parts: [plug(90, 'meross')] }, 365)).toBe('incomplet, 90 jours sur 365');
    expect(measuredNote({ parts: [plug(365)] }, 365)).toBeNull();
    expect(measuredNote({ merged: 3, parts: [plug(365), plug(30), plug(9, 'meross')] }, 365)).toBe('en partie estimé, incomplet');
    expect(measuredNote({}, 365)).toBeNull();
  });
});
