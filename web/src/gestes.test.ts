import { describe, expect, it } from 'vitest';
import type { OfferCost } from './analysis';
import { type Geste, MIN_GESTE_DAYS, MIN_GESTE_EUR, lowerPower, offerSaving, rankGestes } from './gestes';
import { powerVerdict } from './meter';

const cost = (energy: number, subscription: number, days = 365): OfferCost => ({ energy, subscription, days });

describe('offerSaving', () => {
  it('names the cheapest offer and what it saves in a year, subscription included', () => {
    const s = offerSaving({ base: cost(2000, 200), hphc: cost(1900, 220), tempo: cost(1600, 230) }, 'hphc');
    expect(s).toEqual({ best: 'tempo', eur: 290, days: 365 });
  });

  it('brings a window shorter than a year to a year', () => {
    const s = offerSaving({ base: cost(1000, 100, 300), hphc: cost(900, 100, 300), tempo: cost(950, 100, 300) }, 'base');
    expect(s!.best).toBe('hphc');
    expect(s!.eur).toBeCloseTo((100 * 365) / 300, 6);
  });

  it('says nothing when the contract is already the cheapest', () => {
    expect(offerSaving({ base: cost(2000, 200), hphc: cost(1900, 220), tempo: cost(2100, 230) }, 'hphc')).toBeNull();
  });

  it('says nothing under the threshold, and speaks at the threshold', () => {
    const at = (gap: number) => offerSaving({ base: cost(1000 + gap, 0), hphc: cost(1000, 0), tempo: cost(5000, 0) }, 'base');
    expect(at(MIN_GESTE_EUR - 0.01)).toBeNull();
    expect(at(MIN_GESTE_EUR)!.eur).toBeCloseTo(MIN_GESTE_EUR, 6);
  });

  it('says nothing on too few days: a summer alone would not tell the year', () => {
    const costs = (days: number) => ({ base: cost(2000, 200, days), hphc: cost(1500, 200, days), tempo: cost(1500, 200, days) });
    expect(offerSaving(costs(MIN_GESTE_DAYS - 1), 'base')).toBeNull();
    expect(offerSaving(costs(MIN_GESTE_DAYS), 'base')).not.toBeNull();
  });
});

describe('lowerPower', () => {
  it('proposes the lowest step the peak leaves « adaptée »', () => {
    expect(lowerPower(8.3, 12)).toBe(9);
    expect(lowerPower(4.2, 12)).toBe(6);
  });

  it('never proposes a step where the meter could cut', () => {
    // 8.6 kVA: 9 kVA would be « au plus près » (margin under 0.5), so the step above it is proposed
    expect(powerVerdict(8.6, 9).level).toBe('tight');
    expect(lowerPower(8.6, 15)).toBe(12);
    expect(lowerPower(8.6, 12)).toBeNull(); // margin 3.4: « adaptée », nothing to gain safely
  });

  it('proposes nothing when the power is adapted or tight', () => {
    expect(lowerPower(8.3, 9)).toBeNull();
    expect(lowerPower(6, 9)).toBeNull(); // margin 3: « adaptée »
  });
});

describe('rankGestes', () => {
  const g = (id: Geste['id'], eur: number): Geste => ({ id, eur, title: id, detail: '', caution: '', href: '#', link: '' });

  it('orders by euros, drops the absent and the small ones', () => {
    const r = rankGestes([g('consigne', 95), null, g('offre', 301), g('puissance', MIN_GESTE_EUR - 1)]);
    expect(r.map((x) => x.id)).toEqual(['offre', 'consigne']);
  });

  it('keeps a stable order on a tie and drops a figure that is not a number', () => {
    expect(rankGestes([g('puissance', 50), g('consigne', 50), g('offre', Number.NaN)]).map((x) => x.id)).toEqual(['consigne', 'puissance']);
  });
});
