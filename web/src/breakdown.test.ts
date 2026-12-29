import { describe, expect, it } from 'vitest';
import { appliances, breakdown, kwhPerYear, parseDeclared, plugsFrom } from './breakdown';
// #717: the analysis of the month (collector/insights.py plug_series) reads the same plugs, minus the
// clamp-meter channels; tests/test_analyse_prises.py reads the same file.
import plugSeries from './__fixtures__/plug-series.json';

describe('#717 the plugs of the app and of the AI facts agree (plug-series.json)', () => {
  it('plugsFrom keeps the keys of the shared vector', () => {
    const { plugs } = plugsFrom(plugSeries.docs, { names: {}, roles: {} });
    expect(plugs.map((p) => p.key)).toEqual(plugSeries.app);
  });
});

const days = Array.from({ length: 10 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`);
const constant = (v: number) => new Map(days.map((d) => [d, v]));

describe('plugsFrom', () => {
  it('keeps usable plugs, complete days, in kWh, and lists the unusable ones', () => {
    const { plugs, unusable } = plugsFrom({ shelly: {
      plugs: { p0: { name: 'Frigo', usable: true }, p1: { name: 'Box', usable: false }, p2: { name: 'Vide' } },
      daily: { p0: { '2025-01-01': 1000, '2025-01-02': 900, '2025-01-03': 300 } },
      until: { p0: '2025-01-03' },
    } }, { names: {}, roles: {} });
    expect(plugs).toHaveLength(1);
    expect([...plugs[0].daily]).toEqual([
      ['2025-01-01', 1],
      ['2025-01-02', 0.9],
    ]);
    expect(unusable).toEqual(['Box']);
  });
  it('accepts no document', () => {
    expect(plugsFrom({}, { names: {}, roles: {} })).toEqual({ plugs: [], unusable: [], silent: [] });
    expect(plugsFrom({ shelly: null, meross: null }, { names: {}, roles: {} })).toEqual({ plugs: [], unusable: [], silent: [] });
  });
});

// #702: made-up plugs and values only.
const SHELLY = { plugs: { p0: { name: 'Prise A' } }, daily: { p0: { '2025-01-01': 500, '2025-01-02': 500 } } };
const MEROSS = {
  plugs: { m0: { name: 'Appareil 1' }, m1: { name: 'Appareil 2' }, m2: { name: 'Appareil 3' } },
  // m1 offline on the 2nd (absent, never 0); m2 never reported a day
  daily: { m0: { '2025-01-01': 1200, '2025-01-02': 800 }, m1: { '2025-01-01': 300 } },
};

describe('#702 plugsFrom, Shelly and Meross', () => {
  it('one function for both documents: Meross keys m…, Shelly keys p…, Meross marked', () => {
    const { plugs, silent } = plugsFrom({ shelly: SHELLY, meross: MEROSS }, { names: { m1: 'Nommé ici' }, roles: {} });
    expect(silent).toEqual(['Appareil 3']); // named, never a day: said apart, not a 0
    expect(plugs.map((p) => [p.key, p.name, p.brand ?? 'shelly'])).toEqual([
      ['p0', 'Prise A', 'shelly'],
      ['m0', 'Appareil 1', 'meross'],
      ['m1', 'Nommé ici', 'meross'],
    ]);
    expect([...plugs[2].daily]).toEqual([['2025-01-01', 0.3]]); // the missing day stays absent
  });
  it('a plug is never counted twice: a key in both documents is taken once (Shelly)', () => {
    const meross = { plugs: { p0: { name: 'Prise A' }, m0: { name: 'Appareil 1' } }, daily: { p0: { '2025-01-01': 500 }, m0: { '2025-01-01': 1000 } } };
    const { plugs } = plugsFrom({ shelly: SHELLY, meross }, { names: {}, roles: {} });
    expect(plugs.map((p) => p.key)).toEqual(['p0', 'm0']);
    const b = breakdown({ days: ['2025-01-01'], linky: new Map([['2025-01-01', 10]]), heating: new Map(), water: new Map(), plugs, declared: [], talonWatts: null });
    const measured = b.parts.filter((p) => p.kind === 'plug').reduce((s, p) => s + p.kwh, 0);
    expect(measured).toBeCloseTo(1.5); // 0.5 (Shelly) + 1 (Meross), the Shelly plug once
  });
});

describe('v3.1 review: a Meross plug in « Autres usages en détail » counts its measured days only (#702 criterion 3)', () => {
  const days = Array.from({ length: 21 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`);
  const run = (brand: 'shelly' | 'meross', measured: string[], wh = 2600) => {
    const doc = { plugs: { m0: { name: 'Sèche-linge' } }, daily: { m0: Object.fromEntries(measured.map((d) => [d, wh])) } };
    const { plugs } = plugsFrom({ [brand]: doc }, { names: {}, roles: {} });
    return breakdown({ days, linky: new Map(days.map((d) => [d, 10])), heating: new Map(), water: new Map(), plugs, declared: [], talonWatts: 100 }).parts.find((p) => p.name === 'Sèche-linge')!;
  };
  it('a day without reading is not estimated: the same kWh as « Électroménager », not the mean times the period', () => {
    const p = run('meross', ['2025-01-04', '2025-01-11', '2025-01-18']);
    expect(p.kwh).toBeCloseTo(7.8);
    expect(p.watts).toBeCloseTo(7800 / (21 * 24));
    expect(p.measuredDays).toBe(3);
  });
  it('a permanent one keeps its running power', () => {
    const p = run('meross', days.slice(0, 10), 1200);
    expect(p.permanent).toBe(true);
    expect(p.kwh).toBeCloseTo(12);
    expect(p.watts).toBeCloseTo(50);
  });
  it('V1: a Shelly plug counts its measured days only too, and keeps the pace of those days', () => {
    const p = run('shelly', ['2025-01-04', '2025-01-11', '2025-01-18']);
    expect(p.kwh).toBeCloseTo(7.8);
    expect(p.watts).toBeCloseTo(2600 / 24);
    expect(p.measuredDays).toBe(3);
  });
});

describe('code review after #870: a Meross plug and the night base load', () => {
  const year = Array.from({ length: 364 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
  const HOURS = 364 * 24;
  const run = (measured: string[], brand: 'shelly' | 'meross' = 'meross') => {
    const doc = { plugs: { m0: { name: 'Appareil 1' } }, daily: { m0: Object.fromEntries(measured.map((d) => [d, 1200])) } };
    const { plugs } = plugsFrom({ [brand]: doc }, { names: {}, roles: {} });
    const b = breakdown({ days: year, linky: new Map(year.map((d) => [d, 10])), heating: new Map(), water: new Map(), plugs, declared: [], talonWatts: 100 });
    const by = (name: string) => b.parts.find((p) => p.name === name)!;
    return { b, plug: by('Appareil 1'), veille: by('Veille'), left: by('Non attribué') };
  };
  it('a regular weekly cycle (absent days dropped, #702) is not an always-on appliance', () => {
    const { plug, veille } = run(year.filter((_d, i) => i % 7 === 0));
    expect(plug.permanent).toBe(false);
    expect(plug.kwh).toBeCloseTo(62.4);
    expect(kwhPerYear(plug.watts)).toBeCloseTo((62.4 * 8760) / HOURS); // about 63, not 438
    expect(veille.watts).toBeCloseTo(100); // nothing taken from the night base load
  });
  it('an always-on one measured 10 days of 364 takes from the night base load only the energy of its line', () => {
    const { b, plug, veille, left } = run(year.slice(100, 110));
    expect(plug.permanent).toBe(true);
    expect(plug.watts).toBeCloseTo(50); // its running power is still the one shown
    expect(b.talonInParts).toBeCloseTo(12000 / HOURS);
    expect(plug.kwh + veille.kwh).toBeCloseTo((100 * HOURS) / 1000);
    expect(left.kwh).toBeCloseTo(3640 - (100 * HOURS) / 1000); // the 426 kWh do not move to « Non attribué »
  });
  it('an always-on one that lost a week stays permanent', () => {
    expect(run(year.filter((_d, i) => i < 10 || i >= 17)).plug.permanent).toBe(true);
  });
  it('#871 L8: an always-on one offline for months stays permanent, its energy is not counted twice', () => {
    const { b, plug, veille } = run(year.filter((_d, i) => i < 30 || i >= 250));
    expect(plug.permanent).toBe(true);
    expect(plug.kwh + veille.kwh).toBeCloseTo((100 * HOURS) / 1000);
    expect(b.talonInParts).toBeGreaterThan(0);
    // one outage only: an appliance used once a month, or two weeks apart, is not always on
    expect(run(year.filter((_d, i) => i % 30 === 0)).plug.permanent).toBe(false);
    expect(run(year.filter((_d, i) => i % 7 === 0 && (i < 60 || i > 200))).plug.permanent).toBe(false);
  });
  it('#871 L6: the yearly pace of a plug added recently is taken since its first day, not since the start of the period', () => {
    const recent = year.filter((_d, i) => i >= 308 && (i - 308) % 7 === 0); // eight weeks, once a week
    const { plug } = run(recent);
    expect(plug.permanent).toBe(false);
    expect(plug.kwh).toBeCloseTo(9.6);
    expect(kwhPerYear(plug.watts)).toBeCloseTo((9.6 * 8760) / (56 * 24)); // about 63 kWh a year, not 10
    // a single use on the last day is spread over four weeks, not taken as a daily one
    expect(run(year.slice(363)).plug.watts).toBeCloseTo(1200 / (28 * 24));
  });
  it('measured exactly half the days of its span is not « more than half »', () => {
    expect(run(year.slice(0, 11).filter((_d, i) => i % 2 === 0)).plug.permanent).toBe(true); // 6 of 11
    expect(run([0, 1, 2, 3, 4, 9].map((i) => year[i])).plug.permanent).toBe(true); // 6 of 10
    expect(run([0, 1, 2, 3, 4, 11].map((i) => year[i])).plug.permanent).toBe(false); // 6 of 12
  });
  it('V1: a Shelly plug takes from the night base load only the energy of its measured days', () => {
    const { plug, veille, b } = run(year.filter((_d, i) => i % 7 === 0), 'shelly');
    expect(plug.permanent).toBe(true); // the half-of-the-span rule stays a Meross one
    expect(plug.kwh).toBeCloseTo(62.4);
    expect(plug.watts).toBeCloseTo(50); // its pace on the days measured
    expect(veille.watts).toBeCloseTo(100 - 62400 / HOURS);
    expect(b.talonInParts).toBeCloseTo(62400 / HOURS);
  });
});

describe('#702 appliances (« Électroménager »)', () => {
  const { plugs } = plugsFrom({ meross: MEROSS }, { names: {}, roles: {} });
  it('sums the days measured only; a missing day is absent, never 0, and the total is « incomplet »', () => {
    const a = appliances(plugs, '2025-01-01', '2025-01-02');
    expect(a.days).toBe(2);
    expect(a.kwh).toBeCloseTo(2.3);
    expect(a.incomplete).toBe(true);
    expect(a.parts.map((p) => [p.key, p.measured, p.missing])).toEqual([
      ['m0', 2, []],
      ['m1', 1, ['2025-01-02']],
    ]);
    expect(a.buckets).toEqual([
      { key: '2025-01-01', kwh: 1.5, missing: 0 },
      { key: '2025-01-02', kwh: 0.8, missing: 1 },
    ]);
  });
  it('a day no plug measured is a gap (null), not a bar at 0; months sum their days', () => {
    const a = appliances(plugs, '2025-01-01', '2025-01-03');
    expect(a.buckets.at(-1)).toEqual({ key: '2025-01-03', kwh: null, missing: 2 });
    const m = appliances(plugs, '2024-12-30', '2025-01-03', 'month');
    expect(m.buckets.map((b) => [b.key, b.kwh === null ? null : Math.round(b.kwh * 10) / 10, b.missing])).toEqual([
      ['2024-12', null, 4],
      ['2025-01', 2.3, 3],
    ]);
  });
  it('a complete period is not « incomplet »', () => {
    const a = appliances(plugs.slice(0, 1), '2025-01-01', '2025-01-02');
    expect(a.incomplete).toBe(false);
    expect(a.kwh).toBeCloseTo(2);
  });
  it('an empty period gives nothing', () => {
    expect(appliances(plugs, '2025-01-03', '2025-01-01')).toEqual({ days: 0, kwh: 0, parts: [{ key: 'm0', name: 'Appareil 1', kwh: 0, measured: 0, missing: [] }, { key: 'm1', name: 'Appareil 2', kwh: 0, measured: 0, missing: [] }], incomplete: false, buckets: [] });
  });
});

describe('breakdown', () => {
  it('splits the rest into plugs, declared, net talon and unexplained', () => {
    const b = breakdown({
      days,
      linky: constant(20),
      heating: constant(8),
      water: constant(4),
      plugs: [
        { key: 'p0', name: 'Frigo', daily: constant(0.96) }, // 40 W, steady: always on
        { key: 'p1', name: 'Lave-linge', daily: new Map(days.slice(0, 5).map((d, i) => [d, i % 2 ? 1 : 0.01])) },
      ],
      declared: [
        { name: 'Box', watts: 10, hours: 24 },
        { name: 'Four', watts: 2000, hours: 0.5 },
      ],
      talonWatts: 200,
    });
    expect(b.rest).toBeCloseTo(80);
    const by = Object.fromEntries(b.parts.map((p) => [p.name, p]));
    expect(by.Frigo.permanent).toBe(true);
    expect(by.Frigo.kwh).toBeCloseTo(9.6);
    expect(by['Lave-linge'].permanent).toBe(false);
    expect(by['Lave-linge'].measuredDays).toBe(5);
    expect(by['Lave-linge'].kwh).toBeCloseTo(0.01 * 3 + 1 * 2); // V1: the 5 days measured, never estimated
    expect(by.Four.kwh).toBeCloseTo(10);
    // talon 200 W minus fridge 40 W and box 10 W
    expect(by['Veille'].watts).toBeCloseTo(150);
    expect(by['Veille'].kwh).toBeCloseTo(36);
    expect(b.talonWatts).toBe(200);
    expect(b.talonInParts).toBeCloseTo(50);
    const sumParts = b.parts.reduce((s, p) => s + p.kwh, 0);
    expect(sumParts).toBeCloseTo(80);
    expect(b.over).toBe(0);
  });
  it('#348: permanent parts above the standby leave a zero « Veille » row, and say how much they hold', () => {
    const b = breakdown({
      days,
      linky: constant(20),
      heating: constant(8),
      water: constant(4),
      // a circuit of the board measured round the clock, steadier than the night base load
      plugs: [{ key: 'p4c0', name: 'Tableau · canal 1', daily: constant(4.8) }], // 200 W
      declared: [],
      talonWatts: 150,
    });
    const veille = b.parts.find((p) => p.kind === 'talon')!;
    expect(veille.watts).toBe(0);
    expect(b.talonWatts).toBe(150); // the figure of the Veille page, unchanged
    expect(b.talonInParts).toBe(150); // never more than the standby itself
    expect(b.talonWatts! - b.talonInParts).toBe(veille.watts);
  });
  it('flags parts exceeding the rest and never shows a negative remainder', () => {
    const b = breakdown({
      days,
      linky: constant(10),
      heating: constant(9),
      water: constant(0),
      plugs: [],
      declared: [{ name: 'Radiateur d’appoint', watts: 1000, hours: 4 }],
      talonWatts: null,
    });
    expect(b.over).toBeCloseTo(30);
    expect(b.parts.find((p) => p.kind === 'unexplained')!.kwh).toBe(0);
    expect(b.parts.some((p) => p.kind === 'talon')).toBe(false);
  });
});

describe('helpers', () => {
  it('kWh per year and declared validation', () => {
    expect(kwhPerYear(100)).toBeCloseTo(876);
    expect(parseDeclared(' Box ', '12,5', '24')).toEqual({ name: 'Box', watts: 12.5, hours: 24 });
    expect(parseDeclared('', '10', '1')).toMatch(/Nom/);
    expect(parseDeclared('x', '-1', '1')).toMatch(/Puissance/);
    expect(parseDeclared('x', '10', '25')).toMatch(/Durée/);
  });
});
