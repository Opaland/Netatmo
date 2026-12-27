import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import type { Weather } from './analysis';
import { heatSaved, nightsAway, pastWeather, usualSetpoint, waterSaved } from './depart';

const fill = (w: Weather, from: string, n: number, t: number) => {
  for (let i = 0; i < n; i++) w.set(addDays(from, i), [t - 3, t + 3, t]);
};

describe('« Je pars » : dates', () => {
  it('compte les nuits, refuse un retour avant le départ et une absence trop longue', () => {
    expect(nightsAway('2026-12-28', '2027-01-04')).toBe(7);
    expect(nightsAway('2027-01-04', '2026-12-28')).toBeNull();
    expect(nightsAway('2027-01-04', '2027-01-04')).toBeNull();
    expect(nightsAway('2027-01-04', '2027-12-04')).toBeNull();
    expect(nightsAway('', '2027-01-04')).toBeNull();
  });
});

describe('« Je pars » : chauffage évité', () => {
  const w: Weather = new Map();
  fill(w, '2025-12-28', 7, 0); // a cold year
  fill(w, '2024-12-28', 7, 10); // a mild one
  fill(w, '2023-12-28', 3, -20); // three days out of seven: not read
  const past = pastWeather(w, '2026-12-28', 7);
  const fit = { slope: -2, balance: 16 };
  it('lit la météo des mêmes dates, les années presque complètes seulement', () => {
    expect(past).toEqual([Array(7).fill(0), Array(7).fill(10)]);
    expect(pastWeather(new Map([['2027-02-28', [1, 3, 2]]]), '2028-02-29', 1)).toEqual([[2]]);
  });
  it('suit la pente et la baisse demandée, un jour retiré pour la remontée', () => {
    // 19 → 16 °C, 2 kWh per °C: 6 kWh a day, the cold year and the mild one alike, six days out of seven
    expect(heatSaved(past, fit, 19, 16, 7)).toMatchObject({ kwh: 36, low: 36, high: 36, years: 2, temp: 5 });
    // frost protection, 12 °C less: the mild year only had 6 °C to save
    expect(heatSaved(past, fit, 19, 7, 7)).toMatchObject({ kwh: 108, low: 72, high: 144 });
  });
  it('ne promet rien : température laissée plus haute, une seule nuit, pas de météo, pas de pente', () => {
    expect(heatSaved(past, fit, 15, 17, 7)!.kwh).toBe(0);
    expect(heatSaved(past, fit, 19, 16, 1)!.kwh).toBe(0);
    expect(heatSaved([], fit, 19, 16, 7)).toBeNull();
    expect(heatSaved(past, { slope: 0.1, balance: 16 }, 19, 16, 7)).toBeNull();
  });
});

describe('« Je pars » : eau chaude et température habituelle', () => {
  it('prend la journée ordinaire du chauffe-eau, moins une remise en chauffe', () => {
    const water = new Map<string, number>();
    for (let i = 0; i < 30; i++) water.set(addDays('2026-12-26', -i), i === 3 ? 40 : 5);
    expect(waterSaved(water, '2026-12-26', 7)).toBe(30);
    expect(waterSaved(water, '2026-12-26', 1)).toBe(0);
    expect(waterSaved(new Map([['2026-12-26', 5]]), '2026-12-26', 7)).toBeNull();
  });
  it('moyenne les températures demandées des radiateurs, pas celles des autres pièces', () => {
    const room = (t: number | null) => new Map(Array.from({ length: 40 }, (_, i) => [addDays('2026-01-01', i), [20, t]] as [string, [number, number | null]]));
    const temps = new Map([['a', room(18)], ['b', room(20)], ['c', room(5)], ['d', room(null)]]);
    expect(usualSetpoint(temps, new Set(['a', 'b', 'd']), '2026-01-01', '2026-12-31')).toBe(19);
    expect(usualSetpoint(temps, new Set(['d']), '2026-01-01', '2026-12-31')).toBeNull();
  });
});
