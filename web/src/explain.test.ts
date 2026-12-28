// #337: « Expliquer un mois ». The parts add up to the change; each is checked on a small case,
// then January 2026 of the demo (the owner's question): colder, the living room asked 1 °C
// more, the kitchen offline since October 2025 running on its last setting.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays } from './aggregate';
import type { Weather } from './analysis';
import { demoDataset } from './__fixtures__/demo';
import { type ExplainInput, explainMonth, explainSentence, explainWood, explainableMonths, kwhSigned, stepNote } from './explain';
import { applyStopped, estimateOffline, lostRoomDays, offlineRuns, parseStopped } from './room-offline';

const ROOMS = [
  { id: 'a', name: 'Salon', category: 'heating' },
  { id: 'b', name: 'Cuisine', category: 'heating' },
  { id: 'ce', name: 'Chauffe-eau', category: 'water_heater' },
];
const month = (ym: string) => {
  const out: string[] = [];
  for (let d = `${ym}-01`; d.startsWith(ym); d = addDays(d, 1)) out.push(d);
  return out;
};
const rec = (day: string, room: string, kwh: number): DayRecord => ({ day, room, kwh, cat: room === 'ce' ? 'water_heater' : 'heating' });

/** Two Januaries: `cold` °C colder in 2026, `sp` °C more asked in the living room, other usages +`other`/day. */
function input(o: { cold?: number; sp?: number; other?: number; offline?: boolean; linky?: boolean } = {}): ExplainInput {
  const weather: Weather = new Map();
  const records: DayRecord[] = [];
  const linky = new Map<string, number>();
  const temps = new Map<string, Map<string, [number, number | null]>>([['a', new Map()], ['b', new Map()]]);
  for (const ym of ['2025-01', '2026-01']) {
    const now = ym === '2026-01';
    for (const d of month(ym)) {
      const t = 5 - (now ? (o.cold ?? 0) : 0);
      weather.set(d, [t - 3, t + 3, t]);
      const dju = 18 - t;
      const sp = now ? (o.sp ?? 0) : 0;
      const a = 0.5 * dju * (1 + 0.07 * sp);
      const b = 0.25 * dju;
      records.push(rec(d, 'a', a), rec(d, 'ce', 3));
      temps.get('a')!.set(d, [19 + sp, 19 + sp]);
      temps.get('b')!.set(d, [19, 19]);
      const off = o.offline && now;
      if (!off) records.push(rec(d, 'b', b));
      linky.set(d, a + b * (off ? 1.5 : 1) + 3 + 4 + (now ? (o.other ?? 0) : 0));
    }
  }
  // a reference year for the estimate: December 2025, everything read
  for (const d of month('2025-12')) {
    weather.set(d, [2, 8, 5]);
    records.push(rec(d, 'a', 6.5), rec(d, 'b', 3.25), rec(d, 'ce', 3));
    linky.set(d, 6.5 + 3.25 + 3 + 4);
  }
  // other usages vary a little with the cold (not used: constant 4 here)
  const runs = offlineRuns(records, ROOMS, '2026-01-31');
  const estimate = estimateOffline(records, runs, o.linky === false ? new Map() : linky, weather);
  return { month: '2026-01', last: '2026-01-31', records, rooms: ROOMS, weather, linky: o.linky === false ? new Map() : linky, temps, runs, estimate };
}
const step = (e: ReturnType<typeof explainMonth>, k: string) => e!.steps.find((s) => s.key === k)?.kwh ?? 0;
const sumSteps = (e: ReturnType<typeof explainMonth>) => e!.steps.reduce((s, x) => s + x.kwh, 0);

// #570: the water heater without any reading in the reference month (a real account: Sept. 2023 to
// Jan. 2025): its whole consumption read as « Eau chaude +93 kWh » and « Autres usages −93 kWh »
describe('a device without any reading in one of the two months (#570)', () => {
  const base = input();
  const gone = [rec('2024-12-31', 'a', 10), rec('2024-12-31', 'ce', 3), ...base.records.filter((r) => !(r.room === 'ce' && r.day < '2025-02-01'))];
  const runs = offlineRuns(gone, ROOMS, '2026-01-31');
  const i = { ...base, records: gone, runs, estimate: estimateOffline(gone, runs, base.linky, base.weather) };
  it('with the meter: no « Eau chaude » part, the water heater counted in « autres usages » on both sides', () => {
    const e = explainMonth(i)!;
    expect(e.steps.find((s) => s.key === 'eau')).toBeUndefined();
    expect(step(e, 'autres')).toBeCloseTo(0, 6);
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
    expect(stepNote(e, e.steps.find((s) => s.key === 'autres')!)).toBe('compteur − chauffage − eau chaude, dont Chauffe-eau (sans relevé sur l’une des périodes comparées)');
  });
  it('a run is listed when it touches one of the two months, said with its own end', () => {
    const late = gone.filter((r) => !(r.room === 'b' && r.day >= '2025-12-10' && r.day <= '2025-12-20'));
    const runs2 = offlineRuns(late, ROOMS, '2026-01-31');
    const e = explainMonth({ ...i, records: late, runs: runs2 })!;
    expect(e.offline.map((o) => [o.name, o.until, o.unmeasured])).toEqual([['Chauffe-eau', '2025-01-31', true]]);
  });
});

describe('explain a month', () => {
  it('#394: a day of cut is left out of both months, with its day a year earlier', () => {
    const i = input();
    // a power cut on 10 January 2026: the radiators stop, the day falls to 0
    const cutDay = '2026-01-10';
    i.records = i.records.map((r) => (r.day === cutDay ? { ...r, kwh: 0 } : r));
    i.linky.set(cutDay, 0);
    const naive = explainMonth(i)!;
    expect(naive.delta).toBeLessThan(-10); // without the journal: an « économie »
    const e = explainMonth({ ...i, cuts: new Map([[cutDay, 'power'], ['2025-01-20', 'internet']]) })!;
    expect(e.delta).toBeCloseTo(0, 6);
    expect(e.cuts.map((c) => [c.day, c.ref, c.kind, c.on])).toEqual([
      ['2026-01-10', '2025-01-10', 'power', 'now'],
      ['2026-01-20', '2025-01-20', 'internet', 'ref'],
    ]);
    expect(e.weather).not.toBeNull(); // the degree days are counted on the same 29 days
    expect(e.basis).toBe('linky');
    for (const k of ['meteo', 'pieces', 'eau', 'autres']) expect(step(e, k)).toBeCloseTo(0, 6); // no part takes the cut
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
  });

  it('#423: the stove\'s wood leaves out the same days as the electricity', () => {
    const e = explainMonth({ ...input(), cuts: new Map([['2026-01-10', 'power'], ['2025-01-20', 'internet']]) })!;
    // 10 kWh and 1 € of wood every day of both Januaries, 100 kWh on the days of cut
    const daily = new Map<string, [number, number]>();
    for (const d of [...month('2025-01'), ...month('2026-01')]) daily.set(d, ['2026-01-10', '2025-01-10', '2026-01-20', '2025-01-20'].includes(d) ? [100, 10] : [10, 1]);
    const w = explainWood(daily, e);
    expect(w.now).toEqual({ kwh: 290, eur: 29 }); // 31 days − the 10th and the 20th
    expect(w.ref).toEqual({ kwh: 290, eur: 29 });
    expect(explainWood(daily, { ...e, cuts: [] }).now.kwh).toBe(310 + 180); // without cuts, every day
  });

  it('the same month: nothing to explain', () => {
    const e = explainMonth(input())!;
    expect(e.delta).toBeCloseTo(0, 6);
    expect(e.basis).toBe('linky');
    expect(explainSentence(e)).toBe('En janvier 2026, le logement a consommé à peu près autant qu’en janvier 2025 (0 %).');
  });

  it('colder: all of the heating change goes to the weather', () => {
    const e = explainMonth(input({ cold: 2 }))!;
    expect(step(e, 'meteo')).toBeCloseTo(e.delta, 6);
    expect(step(e, 'pieces')).toBeCloseTo(0, 6);
    expect(e.weather!.now).toBeGreaterThan(e.weather!.ref);
    expect(stepNote(e, e.steps[0])).toMatch(/^plus froid : 465 degrés-jours contre 403$/);
  });

  it('1 °C more asked: ≈ 7 % of that room, in « températures demandées »', () => {
    const e = explainMonth(input({ sp: 1 }))!;
    expect(step(e, 'consignes')).toBeCloseTo(e.delta, 6);
    expect(e.setpoint!.now - e.setpoint!.ref).toBeCloseTo(2 / 3, 6); // weighted by consumption, a: 2/3
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
  });

  it('other usages: the meter minus heating and hot water', () => {
    const e = explainMonth(input({ other: 2 }))!;
    expect(step(e, 'autres')).toBeCloseTo(62, 6);
    expect(e.other!.now - e.other!.ref).toBeCloseTo(62, 6);
  });

  it('a room offline: estimated from the meter, never « an economy »', () => {
    const e = explainMonth(input({ offline: true }))!;
    expect(e.offline.map((o) => o.name)).toEqual(['Cuisine']);
    // it ran 1.5 × its usual consumption: + 0.5 × 0.25 × 13 DJU × 31 days
    expect(step(e, 'horsligne')).toBeCloseTo(0.5 * 0.25 * 13 * 31, 6);
    expect(e.steps.find((s) => s.key === 'horsligne')!.estimated).toBe(true);
    expect(step(e, 'pieces')).toBeCloseTo(0, 6);
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
    expect(explainSentence(e)).toMatch(/Surtout Cuisine hors ligne \(\+50 kWh, estimé\)\.$/);
  });

  it('without Linky: radiators and water heater only, the offline room « plus mesurée »', () => {
    const e = explainMonth(input({ offline: true, linky: false }))!;
    expect(e.basis).toBe('intuis');
    expect(e.other).toBeNull();
    const off = e.steps.find((s) => s.key === 'horsligne')!;
    expect(off.kwh).toBeCloseTo(-0.25 * 13 * 31, 6);
    expect(off.estimated).toBe(false);
    expect(stepNote(e, off)).toBe('plus mesurée, sans compteur Linky pour l’estimer');
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
  });

  it('#1054: a later cut at the panel does not rename the outage of the month', () => {
    const later = { room: 'b', from: '2026-06-01', to: '2026-06-30', days: 30, ongoing: true, cut: true };
    const i = input({ offline: true });
    const e = explainMonth({ ...i, runs: [...i.runs, later] })!;
    expect(e.steps.find((s) => s.key === 'horsligne')!.label).not.toBe('Pièces coupées au tableau');
  });

  it('a running month is compared on the same days; no reference, no explanation', () => {
    const i = input({ cold: 1 });
    const e = explainMonth({ ...i, last: '2026-01-10' })!;
    expect([e.from, e.to, e.refFrom, e.refTo, e.partial]).toEqual(['2026-01-01', '2026-01-10', '2025-01-01', '2025-01-10', true]);
    expect(explainSentence(e)).toMatch(/^En janvier 2026 \(du 1er au 10\), le logement a consommé \d+ kWh de plus qu’en janvier 2025/);
    expect(explainMonth({ ...i, month: '2025-01' })).toBeNull();
    expect(explainableMonths(i.records, '2026-01-31')).toEqual(['2026-01']);
  });

  it('kWh with their sign', () => {
    expect([kwhSigned(12.4), kwhSigned(-1234.6), kwhSigned(0.2)]).toEqual(['+12 kWh', '−1\u202f235 kWh', '0 kWh']);
  });
});

describe('a change of heating (a radiator switched off on purpose)', () => {
  it('the stopped room goes whole to « Changement de mode de chauffage (poêle au …) », never to the setpoints', () => {
    const i = input({ offline: true, cold: 2 });
    const stop = { room: 'b', from: '2026-01-01', reason: 'poele' as const, label: 'chauffée par un poêle' };
    const runs = applyStopped(i.runs, [stop]);
    // the stove uses no electricity: the meter does not see the room either
    const linky = new Map([...i.linky].map(([d, v]) => [d, d >= '2026-01-01' ? v - 0.25 * (18 - i.weather!.get(d)![2]) * 1.5 : v]));
    const e = explainMonth({ ...i, runs, linky, estimate: estimateOffline(i.records, runs, linky, i.weather), stopped: new Set([stop.room]) })!;
    const mode = e.steps.find((x) => x.key === 'mode')!;
    expect(mode.label).toBe('Changement de mode de chauffage (poêle : Cuisine)');
    expect(mode.kwh).toBeCloseTo(-0.25 * 13 * 31, 6); // all of January 2025, not scaled by the weather
    expect(e.steps.find((x) => x.key === 'horsligne')).toBeUndefined();
    expect(step(e, 'consignes')).toBeCloseTo(0, 6);
    expect(step(e, 'meteo')).toBeCloseTo(0.5 * 31 * 2, 6); // the living room only
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
    expect(e.stopped.map((x) => x.text)).toEqual(['arrêté depuis le 1er janv. 2026 (poêle)']);
    expect(stepNote(e, mode)).toBe('radiateur arrêté depuis le 1er janv. 2026 (poêle) : chauffée par un poêle');
    expect(explainSentence(e)).toMatch(/le poêle \(Cuisine\) \(−101 kWh\)/);
  });

  it('#440: radiators taken down: same split, said as a change of heating, never a saving', () => {
    const i = input({ offline: true, cold: 2 });
    const stop = { room: 'b', from: '2026-01-01', reason: 'retires' as const, label: '' };
    const runs = applyStopped(i.runs, [stop]);
    const linky = new Map([...i.linky].map(([d, v]) => [d, d >= '2026-01-01' ? v - 0.25 * (18 - i.weather!.get(d)![2]) * 1.5 : v]));
    const e = explainMonth({ ...i, runs, linky, estimate: estimateOffline(i.records, runs, linky, i.weather), stopped: new Set([stop.room]) })!;
    const mode = e.steps.find((x) => x.key === 'mode')!;
    expect(mode.label).toBe('Changement de mode de chauffage (radiateurs retirés : Cuisine)');
    expect(mode.kwh).toBeCloseTo(-0.25 * 13 * 31, 6);
    expect(e.steps.find((x) => x.key === 'horsligne')).toBeUndefined();
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
    expect(stepNote(e, mode)).toBe('radiateur arrêté depuis le 1er janv. 2026 (radiateurs retirés)');
    expect(explainSentence(e)).toMatch(/le retrait des radiateurs \(Cuisine\) \(−101 kWh\)/);
    expect(explainSentence(e)).not.toMatch(/économi/);
  });
});

describe('on the demo: January 2026, the owner’s question', () => {
  it('the stove in the kitchen, a colder month, 1 °C more in a bedroom: the parts add up', async () => {
    const ds = await demoDataset();
    const last = ds.meta.last_day!;
    const runs = applyStopped(offlineRuns(ds.records, ds.meta.rooms, last), parseStopped((ds.meta as { stopped_rooms?: unknown }).stopped_rooms));
    const estimate = estimateOffline(ds.records, runs, ds.linky, ds.weather);
    const e = explainMonth({ month: '2026-01', last, records: ds.records, rooms: ds.meta.rooms, weather: ds.weather, linky: ds.linky, temps: ds.temps, runs, estimate, stopped: new Set(['r-cuisine']) })!;
    expect(e.basis).toBe('linky');
    expect(sumSteps(e)).toBeCloseTo(e.delta, 6);
    expect(step(e, 'mode')).toBeCloseTo(-170, 0); // all of the kitchen of January 2025
    expect(e.steps.find((x) => x.key === 'mode')!.label).toBe('Changement de mode de chauffage (poêle : Cuisine)');
    expect(step(e, 'meteo')).toBeGreaterThan(30);
    expect(step(e, 'consignes')).toBeGreaterThan(5); // the parents' bedroom asked 1 °C more
    expect(e.steps.find((x) => x.key === 'horsligne')).toBeUndefined(); // the bedroom went offline in November 2026
    expect(e.stopped.map((x) => x.id)).toEqual(['r-cuisine']);
    const s = explainSentence(e, 0.2);
    expect(s).toBe(
      'En janvier 2026, le logement a consommé 162 kWh de moins qu’en janvier 2025 (−9 %, ≈ 32 €). Surtout le poêle (Cuisine) (−170 kWh) et les autres usages (−76 kWh) ; en partie compensé par un mois plus froid (+66 kWh).',
    );
  });
});

// Revue du 26/12: February of a leap year has 29 days, its reference (1 to 28 February a year
// earlier, minusYears) 28: the weather of the reference was held « incomplete » and the whole
// change went to the rooms, for the one month where a day more of cold is part of the answer.
describe('février bissextile', () => {
  const leap = (ym: string): ExplainInput => {
    const weather: Weather = new Map();
    const records: DayRecord[] = [];
    // 8 °C in 2023, 3 °C in 2024: exactly 1 kWh per degree day, so all the change is the weather
    for (let d = '2023-01-01'; d <= '2024-03-31'; d = addDays(d, 1)) {
      const t = d < '2024-01-01' ? 8 : 3;
      weather.set(d, [t - 2, t + 2, t]);
      records.push(rec(d, 'a', 18 - t));
    }
    return { month: ym, last: '2024-03-31', records, rooms: ROOMS, weather, linky: new Map(), temps: new Map(), runs: [], estimate: estimateOffline(records, [], new Map(), weather) };
  };
  it.each(['2024-01', '2024-02', '2024-03'])('%s : la météo explique tout l’écart', (ym) => {
    const e = explainMonth(leap(ym))!;
    expect(e.weather).not.toBeNull();
    expect(step(e, 'meteo')).toBeCloseTo(e.now - e.ref, 6);
    expect(step(e, 'pieces')).toBeCloseTo(0, 6);
  });
});

// #871 L20: a day one room lost, next to a day nobody was read, was taken for a run of two: the room
// counted 0 that day instead of the day leaving both months.
describe('#871 L20 : un jour perdu par une pièce, collé à une coupure générale', () => {
  const without = (general: string, alone: string) => {
    const i = input();
    i.records = i.records.filter((r) => r.day !== general && !(r.day === alone && r.room === 'b'));
    i.lost = lostRoomDays(i.records, i.last);
    return explainMonth(i)!;
  };
  it.each([
    ['après', '2026-01-10', '2026-01-11'],
    ['avant', '2026-01-11', '2026-01-10'],
  ])('juste %s : les deux jours sortent des deux mois', (_, general, alone) => {
    const e = without(general, alone);
    expect(e.cuts.map((c) => c.day)).toEqual([general, alone].sort());
    expect(e.rooms.find((r) => r.id === 'b')!.rest).toBeCloseTo(0, 6);
  });
  it('les jours perdus de part et d’autre de la coupure font une série, comme pour les pièces hors ligne', () => {
    const i = input();
    i.records = i.records.filter((r) => r.day !== '2026-01-10' && !(r.room === 'b' && ['2026-01-09', '2026-01-11'].includes(r.day)));
    i.lost = lostRoomDays(i.records, i.last);
    expect(explainMonth(i)!.cuts.map((c) => c.day)).toEqual(['2026-01-10']);
  });
});
