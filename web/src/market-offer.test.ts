// #798, on fictitious prices.
import { describe, expect, it } from 'vitest';
import { type MarketForm, type MarketOffer, easter, isHoliday, isWeekend, marketCost, parseMarketForm, readMarketOffer } from './market-offer';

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

  it('no day: no share made up', () => {
    expect(marketCost([], OFFER)).toEqual({ energy: 0, subscription: 0, days: 0, cheap: 0 });
  });

  it('reads the form: decimal comma, an empty off-peak price is the peak one', () => {
    expect(parseMarketForm(FORM)).toEqual({ name: 'Week-end', week: [0.25, 0.25], weekend: [0.18, 0.15], holidays: true, monthly: 12.5 });
    expect(parseMarketForm({ ...FORM, name: ' ' })).toMatchObject({ name: 'Offre saisie' });
  });

  it('refuses what is not a price: cents, nothing, zero, a word', () => {
    for (const weekHp of ['25', '', '0', '-0,2', 'abc']) expect(parseMarketForm({ ...FORM, weekHp }), weekHp).toMatch(/Prix du kWh/);
    expect(parseMarketForm({ ...FORM, weekendHc: 'x' })).toMatch(/Prix du kWh/);
    for (const monthly of ['', '-1', '500']) expect(parseMarketForm({ ...FORM, monthly }), monthly).toMatch(/Abonnement/);
  });

  it('a note read back keeps the limits of the form', () => {
    expect(readMarketOffer(JSON.parse(JSON.stringify(OFFER)))).toEqual(OFFER);
    for (const bad of [null, 'x', [], {}, { ...OFFER, week: [25, 25] }, { ...OFFER, weekend: [0.1, null] }, { ...OFFER, monthly: '10' }, { ...OFFER, name: 3 }]) expect(readMarketOffer(bad)).toBeNull();
  });
});
