import { describe, expect, it } from 'vitest';
import { breakdown } from './breakdown';
import { MAX_APPLIANCES, MAX_ROOMS, ROW, flowChart, flowSentence, measuredDetail, measuredNote, overText, pct, ribbons } from './flow';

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
    expect(flowChart(split(), [{ id: 'a', name: 'Salon', kwh: 28 }]).flows.some((f) => f.key === 'gone')).toBe(true);
  });

  it('a row alone in its kind says the figure of the sentence; two equal rooms the same one', () => {
    const rooms = [10.3, 10.3, 9.4].map((kwh, i) => ({ id: `r${i}`, name: `P${i}`, kwh }));
    // 50.4 / 17.4 / 32.2: the water takes the point left by the rounding
    const c = flowChart(split({ water: flat(5.17), heating: flat(15) }), rooms);
    expect(c.flows[0].share).toBe(c.flows[1].share);
    const say = flowSentence(c.flows, true).replace(/\u00a0/g, ' ');
    const of = (k: string) => c.flows.filter((f) => f.kind === k).reduce((s, f) => s + f.share, 0);
    expect(say).toContain(`, ${of('water')} % à l’eau chaude`);
    expect(say).toContain(`${of('standby')} % à la veille`);
  });

  it('a row that gathers appliances keeps their parts, for what is estimated in it', () => {
    const declared = Array.from({ length: 6 }, (_, i) => ({ name: `Appareil ${i}`, watts: 5 + i, hours: 24 }));
    expect(flowChart(split({ declared }), []).flows.find((f) => f.key === 'appliances')!.parts).toHaveLength(3);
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
    expect(e[0].from).toBeCloseTo(e[0].to, 1); // level with the first row, seen before the first scroll
  });
  it('a hairline keeps its place in the stack of the meter', () => {
    const { bar, paths } = ribbons([{ pct: 60 }, { pct: 0.1 }, { pct: 39.9 }]);
    const e = paths.map(ends);
    expect(e[1].bottom - e[1].to).toBeCloseTo(3, 1);
    expect(e[2].from).toBeCloseTo(bar.y + bar.h - (e[2].bottom - e[2].to), 1);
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
    expect(measuredNote({ parts: [plug(30)] }, 365)).toBe('estimé');
    expect(measuredNote({ parts: [plug(90, 'meross')] }, 365)).toBe('incomplet');
    expect(measuredNote({ parts: [plug(365)] }, 365)).toBeNull();
    expect(measuredNote({ merged: 3, parts: [plug(365), plug(30), plug(9, 'meross')] }, 365)).toBe('en partie estimé');
    expect(measuredNote({}, 365)).toBeNull();
    expect(measuredDetail([{ parts: [plug(30)] }, { parts: [plug(365), plug(1)] }, {}], 365)).toBe('1 à 30 jours mesurés sur 365');
    expect(measuredDetail([{ parts: [plug(1)] }], 365)).toBe('1 jour mesuré sur 365');
    expect(measuredDetail([{ parts: [plug(365)] }], 365)).toBe('');
  });
  it('the standby is said when it counts, and a share that rounds to nothing is no 0', () => {
    const t = nb(flowSentence([f('heating', 60), f('standby', 39.8), f('water', 0.2)], true))!;
    expect(t).toBe('60 % au chauffage, moins de 1 % à l’eau chaude, 40 % à la veille.');
    expect(nb(flowSentence([f('heating', 99.8), f('other', 0.2)], true))).toMatch(/Le reste, moins de 1 %, n/);
    expect(nb(pct(0))).toBe('moins de 1 %');
    expect(nb(pct(1))).toBe('1 %');
  });
  it('beyond the meter: only what is there is named, and a plug is blamed only when it can be', () => {
    const standby = overText([f('heating', 80), f('standby', 40)], 100, '20 kWh');
    expect(standby).toEqual({ text: 'chauffage et veille font 20 kWh de plus que le compteur, et les parts sont calculées sur leur somme. La veille est une estimation, d’après le niveau bas des nuits.', check: false });
    expect(overText([f('heating', 80), f('appliance', 40)], 100, '20 kWh').check).toBe(true);
    const intuis = overText([f('heating', 80), f('water', 30), f('appliance', 5)], 100, '15 kWh');
    expect(intuis.check).toBe(false);
    expect(intuis.text).toMatch(/à eux seuls/);
  });
});
