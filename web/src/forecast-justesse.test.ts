// How often the range of « Les jours qui viennent » holds the heating that came, on fictitious homes whose
// truth is known. Fixed seeds. Seen red with the past gaps of the home alone (39 to 79 times in 100).
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, dayOfYear } from './aggregate';
import type { Weather } from './analysis';
import { type Forecast, weekForecast } from './forecast';
import { gauss, seeded } from './test-hasard';

const FROM = '2026-10-15';
const HOMES = 300;

/** Share of homes whose range held the truth, and its mean half width, `n` days after the start of the season. */
function held(n: number, habits: number): { share: number; width: number } {
  let inside = 0;
  let total = 0;
  let width = 0;
  for (let seed = 1; seed <= HOMES; seed++) {
    const r = seeded(seed * 7919);
    const weather: Weather = new Map();
    const records: DayRecord[] = [];
    const ahead: Forecast = new Map();
    let cold = 0;
    let drift = 0;
    let off = 0;
    let truth = 0;
    for (let d = FROM, k = 0; k < n + 7; d = addDays(d, 1), k++) {
      cold = 0.75 * cold + 2 * gauss(r);
      drift = 0.95 * drift + Math.sqrt(1 - 0.95 ** 2) * habits * gauss(r);
      const t = 12 - 8 * Math.cos(((dayOfYear(`2025${d.slice(4)}`) - 20) / 365) * 2 * Math.PI) + cold;
      const kwh = Math.max(0, 3.5 * (17 - t)) * Math.max(0, 1 + drift + 0.12 * gauss(r));
      if (k < n) {
        weather.set(d, [t - 3, t + 3, t]);
        records.push({ day: d, room: 'salon', cat: 'heating', kwh });
      } else {
        off = 0.7 * off + gauss(r); // the forecast: about one degree off over the week
        ahead.set(d, [t + off - 3, t + off + 3, t + off]);
        truth += kwh;
      }
    }
    const f = weekForecast(records, weather, ahead, new Set(), addDays(FROM, n - 1));
    if (typeof f === 'string') continue; // fewer than 30 heating days yet
    total++;
    if (truth >= f.low && truth <= f.high) inside++;
    width += (f.high - f.low) / 2 / f.kwh;
  }
  expect(total).toBeGreaterThan(HOMES * 0.9);
  return { share: inside / total, width: width / total };
}

describe('la fourchette des jours qui viennent contient ce qui arrive', () => {
  for (const n of [40, 80, 130])
    for (const habits of [0, 0.08, 0.15])
      it(`${n} jours de saison, habitudes ±${habits * 100} % : neuf fois sur dix`, () => {
        const h = held(n, habits);
        expect(h.share).toBeGreaterThanOrEqual(0.88);
        expect(h.width).toBeLessThan(0.35); // a range that holds everything would say nothing
      });
});
