// How often « Mes gestes » is right, on fictitious homes whose truth is known: the promise « jamais un gain
// inventé » as a rate, not as an example. Fixed seeds. Seen red with a noise of « 9 past gaps in 10 ».
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, dayOfYear } from './aggregate';
import type { Weather } from './analysis';
import { actFit, heatingSeries, measureAct, signatureChange, signatureWeight } from './mes-gestes';
import { gauss, seeded } from './test-hasard';

const FIRST = '2025-10-15';
const LAST = '2026-12-27';
const HOMES = 200;

/** Homes heated under 16 °C, 12 % of noise a day, habits drifting by `habits`; the act changes `effect`. */
function announced(effect: number, habits: number): { gains: number; rises: number } {
  const out = { gains: 0, rises: 0 };
  for (let seed = 1; seed <= HOMES; seed++) {
    const r = seeded(seed * 7919);
    const day = addDays('2026-11-15', Math.floor(r() * 15));
    const weather: Weather = new Map();
    const records: DayRecord[] = [];
    let cold = 0;
    let drift = 0;
    for (let d = FIRST; d <= LAST; d = addDays(d, 1)) {
      cold = 0.75 * cold + 2 * gauss(r);
      drift = 0.95 * drift + Math.sqrt(1 - 0.95 ** 2) * habits * gauss(r);
      const t = 12 - 8 * Math.cos(((dayOfYear(`2025${d.slice(4)}`) - 20) / 365) * 2 * Math.PI) + cold;
      weather.set(d, [t - 3, t + 3, t]);
      records.push({ day: d, room: 'salon', cat: 'heating', kwh: Math.max(0, 2.5 * (16 - t)) * Math.max(0, 1 + drift + 0.12 * gauss(r)) * (d >= day ? 1 + effect : 1) });
    }
    const m = measureAct(day, FIRST, LAST, heatingSeries(records, weather, new Set(), new Set(), signatureWeight(actFit(records, weather, new Set(), day)!)), signatureChange);
    if (m.state !== 'mesure') throw new Error(`logement ${seed} : ${m.state}`);
    if (m.clear) out[m.pct < 0 ? 'gains' : 'rises']++;
  }
  return out;
}

describe('la justesse des gestes, sur des logements dont la vérité est connue', () => {
  for (const habits of [0, 0.08])
    it(`rien n’a changé (habitudes ±${habits * 100} %) : un effet annoncé moins d’une fois sur dix`, () => {
      const a = announced(0, habits);
      expect(a.gains + a.rises).toBeLessThan(HOMES / 10);
    });
  it('15 % de moins dans un logement régulier : vu neuf fois sur dix, jamais pris pour une hausse', () => {
    const a = announced(-0.15, 0);
    expect(a.gains).toBeGreaterThan(HOMES * 0.9);
    expect(a.rises).toBe(0);
  });
  it('25 % de moins dans un logement irrégulier : vu trois fois sur quatre', () => {
    expect(announced(-0.25, 0.08).gains).toBeGreaterThan(HOMES * 0.75);
  });
});
