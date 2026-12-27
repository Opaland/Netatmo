// #1035: above 15 kVA the regulated tariffs have no Base offer. Heures creuses and Tempo are still
// compared, on the days they can both price, and Base is said not to be offered. Fictitious prices.
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import { type DaySplit, type TempoRow, type TrveRow, comparedOffers, compareOffers } from './analysis';
import { noOffersText } from './ev';
import { offerSaving } from './gestes';
import { offersForYear, offersSectionHtml } from './report-sections';

const from = '2024-01-01';
const trve = (kva: number, hc: number, hp: number): TrveRow => ({ from, to: null, kva, fixedYear: 300, hc, hp });
const tempo = (kva: number): TempoRow => ({ from, to: null, kva, fixedYear: 300, prices: { 1: [0.1, 0.12], 2: [0.12, 0.14], 3: [0.15, 0.6] } });

const splits: DaySplit[] = Array.from({ length: 365 }, (_, i) => ({ day: addDays('2025-01-01', i), hc: 5, hp: 10 }));
const colours = new Map(splits.map((s) => [s.day, 1]));
const base = [trve(9, 0.2, 0.2), trve(15, 0.2, 0.2)];
const hphc = [trve(9, 0.15, 0.22), trve(15, 0.15, 0.22), trve(18, 0.15, 0.22)];
const grids = [tempo(9), tempo(15), tempo(18)];
const at = (kva: (day: string) => number, days = splits, b = base) => compareOffers(days, kva, b, hphc, grids, colours);

describe('#1035: the offers above 15 kVA', () => {
  it('compares Heures creuses and Tempo over a year at 18 kVA, Base left out', () => {
    const r = at(() => 18);
    expect(r.hphc.days).toBe(365);
    expect(r.tempo.days).toBe(365);
    expect(r.base).toEqual({ energy: 0, subscription: 0, days: 0 });
    expect(comparedOffers(r)).toEqual(['hphc', 'tempo']);
  });

  it('changes nothing up to 15 kVA: a day without its Base price is not counted', () => {
    expect(at(() => 15).base.days).toBe(365);
    const holed = at(() => 9, splits, []);
    expect([holed.base.days, holed.hphc.days, holed.tempo.days]).toEqual([0, 0, 0]);
  });

  it('leaves Base out of a period that went above 15 kVA: its total would cover fewer days', () => {
    const r = at((d) => (d < '2025-07-01' ? 9 : 18));
    expect(r.hphc.days).toBe(365);
    expect(r.base.days).toBe(0);
    expect(r.base.energy).toBe(0);
  });

  it('never announces the offer it could not price as the cheapest', () => {
    const saving = offerSaving(at(() => 18), 'hphc');
    expect(saving?.best).toBe('tempo');
    const o = offersForYear(2025, { splits, kvaAt: () => 18, base, hphc, tempo: grids, tempoDays: colours, scope: 'logement' })!;
    expect(o.best).toBe('tempo');
    const html = offersSectionHtml(o);
    expect(html).not.toMatch(/<td[^>]*>(<strong>)?Base/);
    expect(html).toContain('Base n’est pas comparée');
    const low = offersForYear(2025, { splits, kvaAt: () => 9, base, hphc, tempo: grids, tempoDays: colours, scope: 'logement' })!;
    expect(offersSectionHtml(low)).not.toContain('Base n’est pas comparée');
  });

  it('a few days at 18 kVA say the days, not that the comparison is impossible', () => {
    expect(noOffersText(18, base, hphc, grids, 12)).toBe('Pas encore de comparaison : 12 jours de relevés, il en faut au moins 30.');
    expect(noOffersText(12, base, hphc, grids, 12)).toBe('Comparaison impossible à 12 kVA : aucun tarif réglementé Base ni Heures creuses ni Tempo à cette puissance.');
  });
});
