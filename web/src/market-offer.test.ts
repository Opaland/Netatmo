import { describe, expect, it } from 'vitest';
import { type MarketOffer, isHoliday, priceOffer, validOffer } from './market-offer';

const offer = (o: Partial<MarketOffer> = {}): MarketOffer => ({ name: '', month: 10, hp: 0.2, hc: null, weHp: null, weHc: null, holidays: false, ...o });
const NOW = { hc: 0.15, hp: 0.25, fixedYear: 0 };
// Friday to Monday: 1 May 2026 is a holiday
const DAYS = ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04'].map((day) => ({ day, hc: 4, hp: 6 }));

describe('#798 offre de marché saisie', () => {
  it('un seul prix : tous les kWh, et l’abonnement au prorata des jours', () => {
    const r = priceOffer(DAYS, offer(), NOW)!;
    expect(r.offer.energy).toBeCloseTo(40 * 0.2);
    expect(r.offer.subscription).toBeCloseTo((120 * 4) / 365);
    expect(r.now.total).toBeCloseTo(16 * 0.15 + 24 * 0.25);
    expect(r.diff).toBeCloseTo(8 + 480 / 365 - 8.4);
    expect(r.weekend).toBe(0);
  });
  it('le week-end à son prix, les jours fériés seulement si l’offre le dit', () => {
    expect(priceOffer(DAYS, offer({ weHp: 0.1 }), NOW)!.offer.energy).toBeCloseTo(20 * 0.2 + 20 * 0.1);
    const r = priceOffer(DAYS, offer({ weHp: 0.1, holidays: true }), NOW)!;
    expect(r.offer.energy).toBeCloseTo(10 * 0.2 + 30 * 0.1);
    expect(r.weekend).toBeCloseTo(0.75);
    // without a weekend price, a holiday changes nothing and no share is told
    expect(priceOffer(DAYS, offer({ holidays: true }), NOW)!.weekend).toBe(0);
  });
  it('heures creuses et week-end ensemble : un prix absent est celui de la semaine', () => {
    const r = priceOffer(DAYS, offer({ hc: 0.12, weHp: 0.14 }), NOW)!;
    expect(r.offer.energy).toBeCloseTo(2 * (6 * 0.2 + 4 * 0.12) + 2 * (6 * 0.14 + 4 * 0.12));
    expect(priceOffer(DAYS, offer({ hc: 0.12, weHp: 0.14, weHc: 0.09 }), NOW)!.offer.energy).toBeCloseTo(2 * (1.2 + 0.48) + 2 * (0.84 + 0.36));
  });
  it('le même prix que le contrat : ni gain ni perte ; aucun jour : rien à dire', () => {
    expect(priceOffer(DAYS, offer({ month: 0, hp: 0.25, hc: 0.15 }), NOW)).toMatchObject({ same: true });
    expect(priceOffer(DAYS, offer({ month: 0, hp: 0.3 }), NOW)!.same).toBe(false);
    expect(priceOffer([], offer(), NOW)).toBeNull();
    expect(priceOffer([{ day: '2026-05-01', hc: 0, hp: 0 }], offer(), NOW)).toBeNull();
  });
  it('les jours fériés, ceux de Pâques compris', () => {
    // Easter: 5 April 2026, 28 March 2027 ; then Monday, Ascension, Whit Monday
    for (const d of ['2026-04-06', '2026-05-14', '2026-05-25', '2027-03-29', '2027-05-06', '2027-05-17', '2026-07-14', '2026-12-25']) expect(isHoliday(d), d).toBe(true);
    for (const d of ['2026-04-05', '2026-04-07', '2026-12-26', '2026-04-03']) expect(isHoliday(d), d).toBe(false);
  });
  it('des centimes, un prix nul ou illisible : refusés, jamais remplacés par un autre prix', () => {
    expect(validOffer({ month: 12, hp: 18.5 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0.2, weHp: 15 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0.2, hc: Number.NaN })).toBeNull();
    expect(validOffer({ month: 0, hp: 0.2, name: '  Zen   Week-End ' })).toEqual(offer({ month: 0, name: 'Zen Week-End' }));
  });
});
