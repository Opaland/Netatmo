// D188: what « à climat égal » differs by over one week when nothing changed, on fictitious homes.
import { describe, expect, it } from 'vitest';
import { addDays, dayOfYear, perDjuChange } from './aggregate';
import { gauss, seeded } from './test-hasard';
import { WEEK_MIN_DJU, WEEK_NOISE } from './week';

/** The gaps, in %, of `start`'s week between two years of the same home heated under 16 °C, habits ±8 %. */
function gaps(start: string): number[] {
  const out: number[] = [];
  for (let seed = 1; seed <= 500; seed++) {
    const r = seeded(seed * 7919);
    const year = () => {
      let cold = 0;
      let drift = 0.08 * gauss(r);
      for (let i = 0; i < 10; i++) cold = 0.75 * cold + 2 * gauss(r);
      let kwh = 0;
      let dju = 0;
      for (let i = 0; i < 7; i++) {
        cold = 0.75 * cold + 2 * gauss(r);
        drift = 0.95 * drift + Math.sqrt(1 - 0.95 ** 2) * 0.08 * gauss(r);
        const t = 12 - 8 * Math.cos(((dayOfYear(addDays(`2025-${start}`, i)) - 20) / 365) * 2 * Math.PI) + cold;
        kwh += 3.5 * Math.max(0, 16 - t) * Math.max(0, 1 + drift + 0.12 * gauss(r));
        dju += Math.max(0, 18 - t);
      }
      return { kwh, dju };
    };
    const a = year();
    const b = year();
    const change = perDjuChange(a.kwh, a.dju, b.kwh, b.dju, WEEK_MIN_DJU);
    if (change !== null) out.push(Math.abs(change));
  }
  return out;
}

describe('une semaine contre la même un an plus tôt, sans que rien n’ait changé', () => {
  for (const start of ['11-10', '01-10', '04-05'])
    it(`semaine du ${start} : sous le seuil au moins trois fois sur quatre, mais souvent au-delà de 5 %`, () => {
      const g = gaps(start);
      expect(g.filter((x) => x < WEEK_NOISE).length / g.length).toBeGreaterThanOrEqual(0.75);
      expect(g.filter((x) => x > 5).length / g.length).toBeGreaterThan(0.5);
    });
});
