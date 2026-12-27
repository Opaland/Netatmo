// #798, on fictitious prices.
import { describe, expect, it } from 'vitest';
import { comparableDays, compareOffers } from './analysis';
import { type MarketForm, type MarketOffer, easter, isHoliday, isWeekend, marketCost, marketDoubts, marketGap, parseMarketForm, readMarketOffer } from './market-offer';

const OFFER: MarketOffer = { name: 'Fictive', week: [0.3, 0.2], weekend: [0.1, 0.05], holidays: true, monthly: 10 };
const FORM: MarketForm = { name: ' Week-end ', weekHp: '0,25', weekHc: '', weekendHp: '0.18', weekendHc: '0,15', holidays: true, monthly: '12,5' };

describe('market offer (#798)', () => {
  it('Easter and the days that follow it', () => {
    expect([2024, 2025, 2026, 2027, 2038].map(easter)).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']);
    for (const d of ['2026-04-06', '2026-05-14', '2026-05-25', '2026-07-14', '2026-12-25']) expect(isHoliday(d), d).toBe(true);
    for (const d of ['2026-04-05', '2026-04-07', '2026-05-15', '2026-12-26', '2026-04-03']) expect(isHoliday(d), d).toBe(false);
  });

  it('11 holidays a year, Easter Monday, Ascension and Whit Monday included', () => {
    const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
    expect(days.filter(isHoliday)).toHaveLength(11);
    expect(days.filter(isWeekend)).toHaveLength(104);
  });

  it('prices each day with its own type, and the subscription by the day', () => {
    const splits = [
      { day: '2026-11-10', hp: 10, hc: 10 }, // Tuesday
      { day: '2026-11-11', hp: 10, hc: 10 }, // Wednesday, a holiday
      { day: '2026-11-14', hp: 10, hc: 10 }, // Saturday
    ];
    const r = marketCost(splits, OFFER);
    expect(r.energy).toBeCloseTo(5 + 1.5 + 1.5);
    expect(r.subscription).toBeCloseTo((3 * 120) / 365);
    expect(r.cheap).toBeCloseTo(2 / 3);
    expect(r.days).toBe(3);
    // the holiday goes back to the price of the week
    expect(marketCost(splits, { ...OFFER, holidays: false }).energy).toBeCloseTo(5 + 5 + 1.5);
  });

  it('#1014: a slip is said, the offer still taken', () => {
    expect(marketDoubts(OFFER, 15)).toEqual([]);
    expect(marketDoubts({ ...OFFER, monthly: 60 }, 15)).toEqual([]); // dear, not absurd
    expect(marketDoubts({ ...OFFER, monthly: 190 }, 15)).toEqual([expect.stringMatching(/montant d’une année/)]);
    expect(marketDoubts({ ...OFFER, monthly: 190 }, null)).toEqual([]); // nothing to compare it with
    for (const o of [{ week: [0.2, 0.3] }, { weekend: [0.05, 0.1] }] as Partial<MarketOffer>[]) expect(marketDoubts({ ...OFFER, ...o }, 15)).toEqual([expect.stringMatching(/inversés/)]);
    expect(marketDoubts({ ...OFFER, week: [0.2, 0.2], weekend: [0.1, 0.1] }, 15)).toEqual([]); // a single price
  });

  it('no day: no share made up', () => {
    expect(marketCost([], OFFER)).toEqual({ energy: 0, subscription: 0, days: 0, cheap: 0 });
  });

  it('reads the form: decimal comma, an empty off-peak price is the peak one', () => {
    expect(parseMarketForm(FORM)).toEqual({ name: 'Week-end', week: [0.25, 0.25], weekend: [0.18, 0.15], holidays: true, monthly: 12.5 });
    expect(parseMarketForm({ ...FORM, name: ' ' })).toMatchObject({ name: 'Offre saisie' });
  });

  it('refuses what is not a price: cents, nothing, zero, a word', () => {
    for (const weekHp of ['25', '', '0', '-0,2', 'abc', '0x1', '1e-1', '0b1']) expect(parseMarketForm({ ...FORM, weekHp }), weekHp).toMatch(/Prix du kWh/);
    expect(parseMarketForm({ ...FORM, weekendHc: 'x' })).toMatch(/Prix du kWh/);
    for (const monthly of ['', '-1', '500']) expect(parseMarketForm({ ...FORM, monthly }), monthly).toMatch(/Abonnement/);
  });

  it('says « moins » when the offer is cheaper, « plus » when it is dearer, « autant » under one euro', () => {
    expect(marketGap(1900, 2000)).toEqual({ word: 'moins', eur: 100 });
    expect(marketGap(2100, 2000)).toEqual({ word: 'plus', eur: 100 });
    expect(marketGap(2000.5, 2000).word).toBe('autant');
  });

  it('is priced on the days the regulated offers count: not one without a Tempo colour', () => {
    const row = { from: '2020-01-01', to: '', kva: 9, fixedYear: 100, hp: 0.2, hc: 0.1 };
    const tempo = { ...row, prices: { 1: [0.1, 0.1], 2: [0.1, 0.1], 3: [0.1, 0.1] } };
    const days = ['2026-11-10', '2026-11-11', '2026-11-12'].map((day) => ({ day, hp: 1, hc: 1 }));
    const colours = new Map([['2026-11-10', 1], ['2026-11-12', 2]]);
    const price = (s: typeof days) => compareOffers(s, () => 9, [row] as never, [row] as never, [tempo] as never, colours);
    const kept = comparableDays(days, price);
    expect(kept.map((d) => d.day)).toEqual(['2026-11-10', '2026-11-12']);
    expect(kept).toHaveLength(price(days).hphc.days);
  });

  it('a note read back keeps the limits of the form', () => {
    expect(readMarketOffer(JSON.parse(JSON.stringify(OFFER)))).toEqual(OFFER);
    for (const bad of [null, 'x', [], {}, { ...OFFER, week: [25, 25] }, { ...OFFER, weekend: [0.1, null] }, { ...OFFER, monthly: '10' }, { ...OFFER, name: 3 }]) expect(readMarketOffer(bad)).toBeNull();
  });
});
