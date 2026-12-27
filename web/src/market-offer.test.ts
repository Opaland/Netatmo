import { describe, expect, it } from 'vitest';
import { type MarketOffer, type OfferDraft, isHoliday, missingPrice, priceOffer, readDraft, readNumber, validOffer } from './market-offer';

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
  it('l’abonnement du contrat au prorata des jours, lui aussi', () => {
    const r = priceOffer(DAYS, offer(), { ...NOW, fixedYear: 365 })!;
    expect(r.now.subscription).toBeCloseTo(4);
    expect(r.now.total).toBeCloseTo(12.4);
  });
  it('« à peu près le même prix » : sous 1 %, ou les mêmes euros', () => {
    const day = [{ day: '2026-05-04', hc: 0, hp: 10000 }];
    const at = (hp: number) => priceOffer(day, offer({ month: 0, hp }), { hc: 0.2, hp: 0.2, fixedYear: 0 })!.same;
    expect([at(0.2018), at(0.2022), at(0.1982), at(0.1978)]).toEqual([true, false, true, false]);
    // two euros of energy, 2 % apart: « ≈ 0 € de plus » would say nothing
    expect(priceOffer([{ day: '2026-05-04', hc: 0, hp: 10 }], offer({ month: 0, hp: 0.204 }), { hc: 0.2, hp: 0.2, fixedYear: 0 })!.same).toBe(true);
  });
  it('un prix de week-end en heures creuses seul ne touche pas les heures pleines, et la part se compte en kWh', () => {
    const uneven = [{ day: '2026-05-02', hc: 10, hp: 20 }, { day: '2026-05-04', hc: 4, hp: 6 }];
    const r = priceOffer(uneven, offer({ hc: 0.15, weHc: 0.1 }), NOW)!;
    expect(r.offer.energy).toBeCloseTo(10 * 0.1 + 20 * 0.2 + 4 * 0.15 + 6 * 0.2);
    expect(r.weekend).toBeCloseTo(0.75);
  });
  it('un contrat aux prix saisis en partie ne se compare pas', () => {
    const p = { base: 0.25, t1: null, t2: null, sub: 12 };
    expect(missingPrice(p)).toBeNull();
    expect(missingPrice({ ...p, sub: null })).toBe('sub');
    expect(missingPrice({ ...p, base: null, t1: 0.16 })).toBe('kwh');
    expect(missingPrice({ ...p, base: null, t1: 0.16, t2: 0.2 })).toBeNull();
  });
  it('un nombre se tape à la virgule ou au point', () => {
    expect(['0,1850', ' 15.65 € ', '12', ',5', '1 000'].map(readNumber)).toEqual([0.185, 15.65, 12, 0.5, 1000]);
    expect(readNumber('  ')).toBeNull();
    for (const t of ['12,5,1', 'abc', '-3', '1e3']) expect(readNumber(t), t).toBeNaN();
  });
  it('une saisie fautive nomme son champ et dit quoi faire', () => {
    const d = (o: Partial<OfferDraft> = {}): OfferDraft => ({ name: '', holidays: false, month: '15,65', hp: '0,18462', hc: '', weHp: '', weHc: '', ...o });
    expect(readDraft(d())).toEqual({ offer: offer({ month: 15.65, hp: 0.18462 }) });
    const said = (o: Partial<OfferDraft>) => {
      const r = readDraft(d(o));
      return 'message' in r ? `${r.field} : ${r.message}` : 'acceptée';
    };
    expect(said({ month: '' })).toBe('month : Indiquez l’abonnement.');
    expect(said({ hp: '18,5' })).toContain('Pour 18,5 centimes, tapez 0,185.');
    expect(said({ weHp: 'gratuit' })).toMatch(/^weHp : « gratuit »/);
    expect(said({ hc: '0' })).toMatch(/^hc : .*zéro.*Laissez vide/);
    expect(said({ month: '201' })).toBe('month : Vérifiez l’abonnement : 200 € au plus.');
    expect(said({ month: '0' })).toBe('acceptée');
  });
  it('les jours fériés, ceux de Pâques compris', () => {
    // Easter: 5 April 2026, 28 March 2027 ; then Monday, Ascension, Whit Monday
    for (const d of ['2026-04-06', '2026-05-14', '2026-05-25', '2027-03-29', '2027-05-06', '2027-05-17', '2026-01-01', '2026-05-01', '2026-05-08', '2026-07-14', '2026-08-15', '2026-11-01', '2026-11-11', '2026-12-25']) expect(isHoliday(d), d).toBe(true);
    for (const d of ['2026-04-05', '2026-04-07', '2026-12-26', '2026-04-03']) expect(isHoliday(d), d).toBe(false);
  });
  it('des centimes, un prix nul ou illisible : refusés, jamais remplacés par un autre prix', () => {
    expect(validOffer({ month: 12, hp: 18.5 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0.2, weHp: 15 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0.2, hc: Number.NaN })).toBeNull();
    expect(validOffer({ month: 201, hp: 0.2 })).toBeNull();
    expect(validOffer({ month: 12, hp: 0.2, holidays: 'non' })!.holidays).toBe(false);
    expect(validOffer({ month: 0, hp: 0.2, name: '  Zen   Week-End ' })).toEqual(offer({ month: 0, name: 'Zen Week-End' }));
  });
});
