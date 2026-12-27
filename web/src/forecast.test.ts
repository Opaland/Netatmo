// #799: the heating of the days to come: the days taken, the signature chosen, the sum and its range.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays } from './aggregate';
import type { Weather } from './analysis';
import {
  ANNOUNCED_ERROR,
  FORECAST_DAYS,
  FORECAST_MIN_DAYS,
  FORECAST_MIN_POINTS,
  type Forecast,
  NO_FORECAST_TEXT,
  aheadDays,
  expectedKwh,
  forecastFit,
  readForecast,
  readMade,
  runError,
  threadDays,
  weekForecast,
} from './forecast';

/** `n` days from `from` on the line kWh = 40 − 2 × T (no heating at 20 °C), `noise(i)` kWh added to day i. */
function season(from: string, n: number, records: DayRecord[], weather: Weather, noise: (i: number) => number = () => 0, temp = (i: number) => (i % 10) + 2) {
  for (let i = 0; i < n; i++) {
    const day = addDays(from, i);
    const t = temp(i);
    records.push({ day, room: 'salon', cat: 'heating', kwh: 40 - 2 * t + noise(i) }, { day, room: 'ce', cat: 'water_heater', kwh: 3 });
    weather.set(day, [t - 3, t + 3, t]);
  }
}

const ahead = (from: string, temps: number[]): Forecast => new Map(temps.map((t, i) => [addDays(from, i), [t - 3, t + 3, t]]));

describe('readForecast : seules les lignes bien formées', () => {
  it('garde un jour et trois nombres finis, écarte le reste sans lever', () => {
    const f = readForecast({
      '2026-11-09': [1, 7, 4],
      '2026-11-10': [1, 7],
      '2026-11-11': [1, 7, Number.NaN],
      '2026-11-12': [1, '7', 4],
      demain: [1, 7, 4],
      '2026-11-13': null,
    });
    expect([...f.keys()]).toEqual(['2026-11-09']);
    for (const bad of [null, undefined, 3, 'x', [], [[1, 2, 3]]]) expect(readForecast(bad).size).toBe(0);
    expect(readMade('2026-11-08')).toBe('2026-11-08');
    for (const bad of [null, 3, '8 novembre', '2026-11-08<b>']) expect(readMade(bad)).toBeNull();
  });
});

describe('aheadDays : les jours qui suivent le dernier jour des données', () => {
  it('prend au plus 7 jours à la suite, à partir du lendemain', () => {
    const f = ahead('2026-11-09', [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const days = aheadDays(new Map(), f, '2026-11-08');
    expect(days).toHaveLength(FORECAST_DAYS);
    expect(days[0]).toEqual(['2026-11-09', 1]);
    expect(days[6]).toEqual(['2026-11-15', 7]);
  });

  it('s’arrête au premier jour sans température : jamais un jour sauté', () => {
    const f = ahead('2026-11-09', [1, 2]);
    f.set('2026-11-12', [0, 6, 3]);
    expect(aheadDays(new Map(), f, '2026-11-08').map(([d]) => d)).toEqual(['2026-11-09', '2026-11-10']);
  });

  it('le jour de la collecte, déjà rangé avec les mesures, compte ; la prévision passe avant', () => {
    const weather: Weather = new Map([['2026-11-09', [0, 6, 3]]]);
    const f = ahead('2026-11-10', [5, 6]);
    expect(aheadDays(weather, f, '2026-11-08')).toEqual([
      ['2026-11-09', 3],
      ['2026-11-10', 5],
      ['2026-11-11', 6],
    ]);
    f.set('2026-11-09', [1, 9, 4]);
    expect(aheadDays(weather, f, '2026-11-08')[0]).toEqual(['2026-11-09', 4]);
  });
});

describe('forecastFit : quelle signature', () => {
  it('la saison en cours dès qu’elle a assez de jours de chauffe', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2025-10-01', 100, records, weather);
    season('2026-10-01', FORECAST_MIN_POINTS, records, weather);
    expect(forecastFit(records, weather, new Set(), '2026-11-09')!.season).toBe('2026-2027');
  });

  it('la saison d’avant tant que la saison en cours est trop jeune', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2025-10-01', 100, records, weather);
    season('2026-10-01', FORECAST_MIN_POINTS - 1, records, weather);
    expect(forecastFit(records, weather, new Set(), '2026-11-09')!.season).toBe('2025-2026');
  });

  it('jamais une saison d’après le jour demandé, et rien sans signature', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2026-10-01', 100, records, weather);
    expect(forecastFit(records, weather, new Set(), '2026-03-01')).toBeNull();
    expect(forecastFit([], new Map(), new Set(), '2026-11-09')).toBeNull();
  });

  it('écarte une saison dont la pente monte avec la température : ce n’est pas une signature de chauffage', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2025-10-01', 60, records, weather);
    // the current season: more kWh the warmer it gets (a stove, a fault): never forecast with it
    for (let i = 0; i < 40; i++) {
      const day = addDays('2026-10-01', i);
      const t = (i % 10) + 2;
      records.push({ day, room: 'salon', cat: 'heating', kwh: 5 + 2 * t });
      weather.set(day, [t - 3, t + 3, t]);
    }
    expect(forecastFit(records, weather, new Set(), '2026-11-15')!.season).toBe('2025-2026');
  });

  it('laisse hors de la signature les jours non jugés', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2025-10-01', 60, records, weather, (i) => (i === 5 ? 500 : 0));
    const f = forecastFit(records, weather, new Set(['2025-10-06']), '2025-12-15')!;
    expect(f.fit.slope).toBeCloseTo(-2, 6);
    expect(f.points.some((p) => p[2] === '2025-10-06')).toBe(false);
  });
});

describe('weekForecast : la somme et sa fourchette', () => {
  const base = () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2026-10-01', 39, records, weather); // 1 Oct → 8 Nov
    return { records, weather };
  };

  it('additionne ce que la signature attend de chaque jour annoncé, chauffage seul', () => {
    const { records, weather } = base();
    const r = weekForecast(records, weather, ahead('2026-11-09', [5, 5, 5, 5, 5, 5, 5]), new Set(), '2026-11-08');
    if (typeof r === 'string') throw new Error(r);
    expect(r.from).toBe('2026-11-09');
    expect(r.to).toBe('2026-11-15');
    expect(r.kwh).toBeCloseTo(7 * 30, 6); // 40 − 2 × 5, the hot water (3 kWh a day) is not in it
    expect(r.mean).toBeCloseTo(5, 6);
    // a perfect line: the range is the error of the weather announced alone, 2 kWh per °C for 7 days
    expect(r.kwh - r.low).toBeCloseTo(1.96 * ANNOUNCED_ERROR * 2 * 7, 6);
    expect(r.high - r.kwh).toBeCloseTo(1.96 * ANNOUNCED_ERROR * 2 * 7, 6);
    expect(r.season).toBe('2026-2027');
  });

  it('un jour annoncé au-dessus de la température de non-chauffage compte 0, jamais moins', () => {
    const { records, weather } = base();
    const r = weekForecast(records, weather, ahead('2026-11-09', [25, 25, 10]), new Set(), '2026-11-08');
    if (typeof r === 'string') throw new Error(r);
    expect(r.days.map((d) => d.kwh)).toEqual([0, 0, expect.closeTo(20, 6)]);
    expect(r.kwh).toBeCloseTo(20, 6);
  });

  it('la fourchette vient des suites de jours passées : des jours qui se trompent ensemble l’élargissent', () => {
    const together: DayRecord[] = [];
    const apart: DayRecord[] = [];
    const w1: Weather = new Map();
    const w2: Weather = new Map();
    // the same residuals (+4 or −4 kWh): fourteen days of a kind in a row, or one day in two
    season('2026-09-20', 56, together, w1, (i) => (Math.floor(i / 14) % 2 ? -4 : 4), () => 6);
    season('2026-09-20', 56, apart, w2, (i) => (i % 2 ? -4 : 4), () => 6);
    // a flat temperature gives no slope: vary it without touching the residuals' pattern
    const vary = (records: DayRecord[], weather: Weather) => {
      for (const r of records) {
        if (r.cat !== 'heating') continue;
        const i = Number(r.day.slice(8, 10)) % 5;
        weather.set(r.day, [3 + i, 9 + i, 6 + i]);
        r.kwh -= 2 * i;
      }
    };
    vary(together, w1);
    vary(apart, w2);
    const f = ahead('2026-11-15', [6, 6, 6, 6, 6, 6, 6]);
    const a = weekForecast(together, w1, f, new Set(), '2026-11-14');
    const b = weekForecast(apart, w2, f, new Set(), '2026-11-14');
    if (typeof a === 'string' || typeof b === 'string') throw new Error(`${String(a)} ${String(b)}`);
    const widthA = a.high - a.low;
    const widthB = b.high - b.low;
    expect(widthA).toBeGreaterThan(1.5 * widthB);
    expect(widthB).toBeGreaterThan(0);
    expect(a.low).toBeGreaterThanOrEqual(0);
    // never less than what a run of seven days missed
    expect(a.high - a.kwh).toBeGreaterThan(1.96 * runError(forecastFit(together, w1, new Set(), '2026-11-15')!, 7));
  });

  it('le bas de la fourchette ne descend jamais sous zéro', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    season('2026-09-20', 56, records, weather, (i) => (Math.floor(i / 14) % 2 ? -6 : 6));
    const r = weekForecast(records, weather, ahead('2026-11-15', [19, 19, 19]), new Set(), '2026-11-14');
    if (typeof r === 'string') throw new Error(r);
    expect(r.kwh).toBeLessThan(r.high - r.kwh); // the margin is larger than the sum
    expect(r.low).toBe(0);
  });

  it('sous FORECAST_MIN_RUNS suites, la fourchette retombe sur l’écart d’un jour × √n', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    // one day in two measured: no run of 7 days exists
    season('2025-10-01', 80, records, weather, (i) => (i % 4 < 2 ? 3 : -3));
    const kept = records.filter((r) => Number(r.day.slice(8, 10)) % 2 === 0);
    const f = forecastFit(kept, weather, new Set(), '2026-03-01')!;
    const res = f.points.map(([t, k]) => k - expectedKwh(f.fit, t));
    const daily = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / (res.length - 2));
    expect(runError(f, 7)).toBeCloseTo(daily * Math.sqrt(7), 6);
  });

  it('compare aux mêmes jours écoulés seulement s’ils sont tous relevés et jugés', () => {
    const { records, weather } = base();
    const f = ahead('2026-11-09', [5, 5, 5, 5, 5, 5, 5]);
    const whole = weekForecast(records, weather, f, new Set(), '2026-11-08');
    if (typeof whole === 'string') throw new Error(whole);
    const days = Array.from({ length: 7 }, (_, i) => addDays('2026-11-02', i));
    const heat = records.filter((r) => r.cat === 'heating' && days.includes(r.day)).reduce((s, r) => s + r.kwh, 0);
    expect(whole.past!.kwh).toBeCloseTo(heat, 6);
    expect(whole.past!.mean).toBeCloseTo(days.reduce((s, d) => s + weather.get(d)![2], 0) / 7, 6);
    const hole = weekForecast(records.filter((r) => r.day !== '2026-11-05'), weather, f, new Set(), '2026-11-08');
    const cut = weekForecast(records, weather, f, new Set(['2026-11-05']), '2026-11-08');
    expect(typeof hole !== 'string' && hole.past).toBeNull();
    expect(typeof cut !== 'string' && cut.past).toBeNull();
  });

  it('dit pourquoi il n’y a rien : pas de météo, pas assez de jours annoncés, pas de signature', () => {
    const { records, weather } = base();
    expect(weekForecast(records, null, ahead('2026-11-09', [5, 5, 5]), new Set(), '2026-11-08')).toBe('sans-meteo');
    expect(weekForecast(records, weather, ahead('2026-11-09', Array(FORECAST_MIN_DAYS - 1).fill(5)), new Set(), '2026-11-08')).toBe('sans-prevision');
    expect(typeof weekForecast(records, weather, ahead('2026-11-09', Array(FORECAST_MIN_DAYS).fill(5)), new Set(), '2026-11-08')).toBe('object');
    expect(weekForecast([], weather, ahead('2026-11-09', [5, 5, 5]), new Set(), '2026-11-08')).toBe('sans-signature');
    expect(NO_FORECAST_TEXT['sans-prevision']).toContain('prochaine collecte');
  });
});

describe('threadDays : le fil des jours, mesuré puis attendu (#884)', () => {
  const weather: Weather = new Map();
  const records: DayRecord[] = [];
  season('2026-11-02', 7, records, weather); // T = 2..8, heating 36..24
  records.push({ day: '2026-11-05', room: 'bureau', cat: 'heating', kwh: 1 }, { day: '2026-11-01', room: 'salon', cat: 'heating', kwh: 99 });
  const expected = [{ day: '2026-11-09', mean: 4, kwh: 32 }, { day: '2026-11-10', mean: 5, kwh: 30 }];

  it('sept jours mesurés finissant au dernier jour, chauffage seul et sommé par jour, puis les jours attendus', () => {
    const t = threadDays(records, weather, '2026-11-08', expected);
    expect(t.map((d) => d.day)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10']);
    expect(t.slice(0, 7).map((d) => d.kwh)).toEqual([36, 34, 32, 31, 28, 26, 24]); // the 5th: 30 + 1 (two rooms), never the water heater
    expect(t.slice(0, 7).map((d) => d.mean)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(t.map((d) => d.ahead)).toEqual([false, false, false, false, false, false, false, true, true]);
    expect(t.slice(7)).toEqual([{ day: '2026-11-09', kwh: 32, mean: 4, ahead: true }, { day: '2026-11-10', kwh: 30, mean: 5, ahead: true }]);
  });

  it('un jour sans relevé de chauffage ou sans température dit null, pas zéro', () => {
    const t = threadDays(records.filter((r) => r.day !== '2026-11-04'), new Map([...weather].filter(([d]) => d !== '2026-11-06')), '2026-11-08', []);
    expect(t).toHaveLength(7);
    expect(t[2]).toEqual({ day: '2026-11-04', kwh: null, mean: 4, ahead: false });
    expect(t[4]).toEqual({ day: '2026-11-06', kwh: 28, mean: null, ahead: false });
    expect(threadDays(records, null, '2026-11-08', [], 3).map((d) => [d.day, d.mean])).toEqual([['2026-11-06', null], ['2026-11-07', null], ['2026-11-08', null]]);
  });
});
