// S-2.3: reconciling the app's cost with an invoice.
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import { type TrveRow, compareOffers, daySplits, energyCostTrve } from './analysis';
import { type Invoice, periodDays, looksLikeBalance, reconcile, tolerance, validInvoice } from './invoice';

const row: TrveRow = { from: '2025-02-01', to: null, kva: 9, fixedYear: 365, hc: 0.2, hp: 0.25 };
const priceAt = (d: string) => (d >= row.from ? row : null);

function days(from: string, n: number, v: number) {
  const m = new Map<string, number>();
  for (let i = 0; i < n; i++) m.set(addDays(from, i), v);
  return m;
}

const inv = (o: Partial<Invoice> = {}): Invoice => ({
  from: '2025-03-01',
  to: '2025-03-31',
  amount: 0,
  kwh: null,
  subscription: true,
  estimated: false,
  ...o,
});

describe('validInvoice', () => {
  it('keeps a clean invoice and rejects broken ones', () => {
    expect(validInvoice({ from: '2025-03-01', to: '2025-03-31', amount: 120.5, kwh: 400 })).toEqual(inv({ amount: 120.5, kwh: 400 }));
    expect(validInvoice({ from: '2025-03-31', to: '2025-03-01', amount: 1 })).toBeNull();
    expect(validInvoice({ from: '2025-03-01', to: '2025-03-31', amount: -1 })).toBeNull();
    expect(validInvoice({ from: 'mars', to: '2025-03-31', amount: 1 })).toBeNull();
    expect(validInvoice(null)).toBeNull();
    expect(validInvoice({ from: '2025-03-01', to: '2025-03-02', amount: 3, kwh: 'x', estimated: true })?.kwh).toBeNull();
  });
  it('counts both ends of the period', () => {
    expect(periodDays('2025-03-01', '2025-03-31')).toBe(31);
    expect(periodDays('2024-02-01', '2024-02-29')).toBe(29);
  });
});

describe('reconcile', () => {
  const data = {
    linky: days('2025-03-01', 31, 20), // 620 kWh
    heat: days('2025-03-01', 31, 10),
    water: days('2025-03-01', 31, 4),
    priceAt,
    offShare: 0.4, // 0.4 × 0.20 + 0.6 × 0.25 = 0.23 €/kWh
  };
  const energy = 620 * 0.23; // 142.6
  const sub = 31; // 365 € a year, 1 € a day

  it('finds an invoice that matches the meter and the regulated tariff', () => {
    const r = reconcile(inv({ amount: energy + sub + 1, kwh: 620 }), data);
    expect(r.avgPrice).toBeCloseTo(0.23);
    expect(r.appTotal).toBeCloseTo(energy + sub);
    expect(r.gap).toBeCloseTo(1);
    expect(r.verdict).toBe('ok');
    expect(r.lines.find((l) => l.kind === 'residual')!.text).toMatch(/négligeable/);
    // heating + water heater share, priced at the average price when no cost is given
    expect(r.heatCost).toBeCloseTo(310 * 0.23);
    expect(r.waterCost).toBeCloseTo(124 * 0.23);
    expect(r.otherCost).toBeCloseTo(186 * 0.23);
  });

  it('#1020: the bill and the comparison of the offers give the same amount for the same days', () => {
    // 8 kWh of water heater, all at night, in a home of 20 kWh: the other 12 are spread over the day
    const water = [...data.linky.keys()].map((day) => ({ day, room: 'ce', cat: 'water_heater' as const, kwh: 8 }));
    const tariffs = new Map([['ce', new Map(water.map((r) => [r.day, [0, 8, 0] as [number, number, number]]))]]);
    const splits = daySplits(water, tariffs, 1, { perRoom: new Map(), overall: 1 }, data.linky);
    const off = new Map(splits.map((x) => [x.day, x.hc / (x.hc + x.hp)]));
    const tempo = [{ from: row.from, to: null, kva: 9, fixedYear: 365, prices: { 1: [0.1, 0.2], 2: [0.1, 0.2], 3: [0.1, 0.7] } }] as unknown as Parameters<typeof compareOffers>[4];
    const offer = compareOffers(splits, () => 9, [row], [row], tempo, new Map(splits.map((x) => [x.day, 1]))).hphc;
    const bill = reconcile(inv(), { ...data, offShare: 1, offAt: (d) => off.get(d) });
    expect(offer.days).toBe(31);
    expect(bill.energy).toBeCloseTo(offer.energy, 9);
    expect(bill.appTotal).toBeCloseTo(offer.energy + offer.subscription, 9);
    expect(bill.energy).toBeCloseTo(31 * (12 * 0.2 + 8 * 0.25), 9);
  });

  it('explains an estimated reading by the kWh billed in excess', () => {
    const r = reconcile(inv({ amount: energy + sub + 50 * 0.23, kwh: 670, estimated: true }), data);
    const k = r.lines.find((l) => l.kind === 'kwh')!;
    expect(k.eur).toBeCloseTo(11.5);
    expect(k.text).toMatch(/Relevé estimé.*50 kWh de plus/);
    expect(r.residual).toBeCloseTo(0);
    expect(r.verdict).toBe('ok');
  });

  it('flags what it cannot explain', () => {
    const r = reconcile(inv({ amount: energy + sub + 40 }), data);
    expect(r.verdict).toBe('unexplained');
    expect(r.residual).toBeCloseTo(40);
    expect(r.lines.find((l) => l.kind === 'residual')!.text).toMatch(/non expliqué/);
  });

  it('leaves the subscription out when the invoice does', () => {
    const r = reconcile(inv({ amount: energy, subscription: false }), data);
    expect(r.subscription).toBeNull();
    expect(r.gap).toBeCloseTo(0);
  });

  it('prices the days without a price at the average, and says the subscription days (#841)', () => {
    const late = (d: string) => (d >= '2025-03-16' ? row : null); // the contract starts mid-invoice
    const r = reconcile(inv({ amount: energy + 16, kwh: 620 }), { ...data, priceAt: late });
    expect(r.appTotal).toBeCloseTo(energy + 16); // 620 kWh, and 16 days of subscription
    expect(r.gap).toBeCloseTo(0);
    expect(r.otherCost).toBeCloseTo(186 * 0.23);
    expect(r.lines.find((l) => l.kind === 'unpriced')!.text).toMatch(/^15 jours sans prix connu .*300 kWh .*69,00 €/);
    expect(r.lines.find((l) => l.kind === 'subscription')!.text).toMatch(/16,00 € pour 16 jours sur 31/);
    const whole = reconcile(inv({ amount: energy + sub }), data);
    expect(whole.lines.some((l) => l.kind === 'unpriced')).toBe(false);
    expect(whole.lines.find((l) => l.kind === 'subscription')!.text).toContain('pour 31 jours.');
  });

  it('absorbs no heating nor hot water of the days without a price into « autres usages »', () => {
    const late = (d: string) => (d >= '2025-03-16' ? row : null);
    for (const room of ['heat', 'water'] as const) {
      // the whole meter is one Intuis appliance: nothing else in the home
      const kwhByDay = days('2025-03-01', 31, 20);
      const records = [...kwhByDay].map(([day, kwh]) => ({ day, room: 'a', cat: room === 'heat' ? ('heating' as const) : ('water_heater' as const), kwh }));
      // the cost as views/invoice.ts gives it (costOf under a regulated tariff: energyCostTrve)
      const cost = energyCostTrve(records, new Map(), late, 0, 2, { perRoom: new Map(), overall: 0.4 }).energy;
      const none = new Map<string, number>();
      const r = reconcile(inv({ amount: energy + 16 }), {
        ...data,
        linky: kwhByDay,
        heat: room === 'heat' ? kwhByDay : none,
        water: room === 'water' ? kwhByDay : none,
        priceAt: late,
        heatCost: room === 'heat' ? cost : 0,
        waterCost: room === 'water' ? cost : 0,
      });
      expect(room === 'heat' ? r.heatCost : r.waterCost).toBeCloseTo(620 * 0.23);
      expect(r.otherCost).toBeCloseTo(0);
    }
  });

  it('fills missing meter days with the average of the others', () => {
    const linky = new Map(data.linky);
    linky.delete('2025-03-10');
    linky.delete('2025-03-11');
    const r = reconcile(inv({ amount: energy + sub }), { ...data, linky });
    expect(r.missingDays).toBe(2);
    expect(r.missingKwh).toBeCloseTo(40);
    expect(r.appTotal).toBeCloseTo(energy + sub);
    expect(r.lines.some((l) => l.kind === 'missing' && /2 jours sans relevé Linky/.test(l.text))).toBe(true);
  });

  it('prices only the radiators and the water heater without a Linky meter', () => {
    const r = reconcile(inv({ amount: 434 * 0.23 + sub + 30 }), { ...data, linky: new Map() });
    expect(r.scope).toBe('heating');
    expect(r.appKwh).toBe(434);
    expect(r.lines[0].kind).toBe('scope');
    expect(r.otherCost).toBeNull();
  });

  it('says so when no price is known for the period', () => {
    const r = reconcile(inv({ from: '2025-01-01', to: '2025-01-31', amount: 100 }), data);
    expect(r.verdict).toBe('no-price');
    expect(r.gap).toBeNull();
  });

  it('tolerates 3 % of the invoice, 2 € at least', () => {
    expect(tolerance(10)).toBe(2);
    expect(tolerance(300)).toBeCloseTo(9);
  });
});

describe('un solde saisi à la place du total', () => {
  const r = { appTotal: 2000, appKwh: 9000 };
  it('se reconnaît au montant, sauf si les kWh de la facture sont aussi bas', () => {
    expect(looksLikeBalance({ amount: 150, kwh: null }, r)).toBe(true);
    expect(looksLikeBalance({ amount: 150, kwh: 9100 }, r)).toBe(true);
    expect(looksLikeBalance({ amount: 900, kwh: 4000 }, r)).toBe(false);
    expect(looksLikeBalance({ amount: 1500, kwh: null }, r)).toBe(false);
  });
});
