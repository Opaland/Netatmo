// D173: the wiring of the bill (views/bill-state.ts, views/day-splits.ts). The
// pure rules have their own tests; here, that the screens give them the same split and the same prices.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DayRecord, type Meta, addDays } from './aggregate';
import { NO_PRICES, type TariffMap, type TrveRow } from './analysis';

const h = vi.hoisted(() => ({ ds: null as unknown, state: null as unknown, tenant: false }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  activeRooms: () => [],
  onLock: () => {},
  onDatasetLoaded: () => {},
  rawDataset: () => null,
  rerender: () => {},
}));
vi.mock('./charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => {}, fmtKwh: String }));
vi.mock('./tenant', () => ({ tenant: () => ({ on: h.tenant, leaseFrom: null, leaseTo: null }) }));
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });

const { costOf } = await import('./ui');
const { billInputs, billNow, meterEnergy, meterPricing } = await import('./views/bill-state');
const { billCard } = await import('./views/bill');
const { homeSplits } = await import('./views/day-splits');
const { reconcile } = await import('./invoice');
const { LS_BUDGET, LS_BUDGET_SCOPE, LS_PLAN } = await import('./money');

const PRICES: TrveRow[] = [
  { from: '2024-01-01', to: '2025-12-31', kva: 9, fixedYear: 100, hc: 0.2, hp: 0.3 },
  { from: '2026-01-01', to: null, kva: 9, fixedYear: 100, hc: 0.1, hp: 0.2 },
];
/** One radiator, `peak` of its 10 kWh in peak hours, under a meter of `meter` kWh a day. */
function dataset({ to = '2026-11-15', meter = 16, peak = (_d: string): number => 5, prices = PRICES } = {}) {
  const records: DayRecord[] = [];
  const tariffs: TariffMap = new Map([['a', new Map()]]);
  const linky = new Map<string, number>();
  for (let d = '2024-10-01'; d <= to; d = addDays(d, 1)) {
    records.push({ day: d, room: 'a', cat: 'heating', kwh: 10 });
    tariffs.get('a')!.set(d, [0, peak(d), 10 - peak(d)]); // [flat, column 1, column 2]
    linky.set(d, meter);
  }
  const meta = { contract: [{ from: '2020-01-01', offer: 'edf-trv-hphc', kva: 9 }], rooms: [{ id: 'a', name: 'A', category: 'heating' }], last_day: to } as unknown as Meta;
  return { source: 'test', key: null, meta, records, tariffs, linky, weather: null, offers: new Map([['edf-trv-hphc', prices]]) };
}
beforeEach(() => {
  mem.clear();
  h.tenant = false;
  h.state = { priceMode: 'trve', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all', rooms: null };
  h.ds = dataset();
});

describe('one split of the off-peak hours', () => {
  it('the bill prices each day with the split the offers read, not with an average', () => {
    h.ds = dataset({ peak: (d) => (d < '2026-11-08' ? 10 : 0) });
    const splits = new Map(homeSplits().map((s) => [s.day, s]));
    const days = ['2026-11-01', '2026-11-10'];
    for (const day of days) {
      const s = splits.get(day)!;
      const r = reconcile({ from: day, to: day, amount: 1, kwh: null, subscription: false, estimated: false }, { linky: billInputs().linky, heat: new Map(), water: new Map(), ...meterPricing() });
      expect(r.energy).toBeCloseTo(s.hc * 0.1 + s.hp * 0.2, 9);
    }
    expect(splits.get(days[0])!.hc).not.toBeCloseTo(splits.get(days[1])!.hc, 3);
  });
  it('the rooms read above the meter are brought down to it', () => {
    h.ds = dataset({ meter: 8 });
    const s = homeSplits().at(-1)!;
    expect(s.hc + s.hp).toBeCloseTo(8, 9);
    expect(s.hc / 8).toBeCloseTo(0.5, 9);
  });
  it('another dataset is read again', () => {
    homeSplits();
    h.ds = dataset({ meter: 40 });
    const s = homeSplits().at(-1)!;
    expect(s.hc + s.hp).toBeCloseTo(40, 9);
  });
});

describe('who gets a whole bill', () => {
  it('the holder: the month to its end, at the pace of the year', () => {
    const now = billNow();
    expect(typeof now.projection).toBe('object');
    expect(now.monthEnd!.total).toBeGreaterThan(now.month!.energy);
  });
  it('#1025: a hole of the meter in the year hides the year, not the month', () => {
    const d = dataset();
    for (let day = '2026-01-05'; day <= '2026-10-25'; day = addDays(day, 1)) d.linky.delete(day);
    h.ds = d;
    const now = billNow();
    expect(now.projection).toBe('too-many-missing');
    expect(now.monthEnd!.total).toBeGreaterThan(now.month!.total);
    const card = billCard(now).replace(/\s+/g, ' ');
    expect(card).toMatch(/Plus de la moitié des jours/);
    expect(card).toMatch(/>Novembre, au 15 : \d+ €, ≈ \d+ € à la fin du mois, abonnement compris\./);
  });
  it('a tenant: no meter, so no bill', () => {
    h.tenant = true;
    expect(billInputs().linky.size).toBe(0);
    expect(typeof billNow().projection).toBe('string');
  });
});

describe('the part of the price in a change', () => {
  const at = (from: string, to: string) => (h.ds as { records: DayRecord[] }).records.filter((r) => r.day >= from && r.day <= to);
  it('the same kWh at the prices of a year earlier, for the meter', () => {
    const [f, t] = ['2026-11-01', '2026-11-10'];
    expect(meterEnergy(f, t, new Set())! - meterEnergy(f, t, new Set(), true)!).toBeCloseTo(-0.1 * 16 * 10, 9);
    expect(meterEnergy(f, t, new Set([t]))).toBeCloseTo((meterEnergy(f, t, new Set())! * 9) / 10, 9);
  });
  it('more off-peak hours at unchanged prices: a cheaper kWh, and no part of the price', () => {
    h.ds = dataset({ prices: [{ ...PRICES[0], to: null }], peak: (d) => (d < '2026-01-01' ? 10 : 0) });
    const [f, t] = ['2026-11-01', '2026-11-10'];
    expect(costOf(at(f, t), f, t)! / 100).not.toBeCloseTo(costOf(at('2025-11-01', '2025-11-10'), '2025-11-01', '2025-11-10')! / 100, 3);
    expect(meterEnergy(f, t, new Set())! - meterEnergy(f, t, new Set(), true)!).toBeCloseTo(0, 9);
  });
  it('a day without a known price a year earlier: not told', () => {
    h.ds = dataset({ prices: [PRICES[1]] });
    expect(meterEnergy('2026-11-01', '2026-11-10', new Set(), true)).toBeNull();
  });
});

describe('the Budget card of « Ma facture » (#1117)', () => {
  const page = async (to: string, priced = true) => {
    const { mountBill } = await import('./views/bill');
    const d = dataset({ to });
    if (!priced) d.meta.contract = []; // no shared contract, no manual price
    h.ds = d;
    let out = '';
    mountBill({ isConnected: true, removeAttribute: () => {}, set outerHTML(v: string) { out = String(v); } } as unknown as HTMLElement);
    return out;
  };
  beforeEach(() => void mem.set(LS_BUDGET, '2300').set(LS_BUDGET_SCOPE, 'home'));

  it('keeps a saved budget, with why it cannot be followed yet, early in January', async () => {
    const out = await page('2027-01-03');
    expect(out).not.toContain('Aucun budget fixé');
    expect(out).toContain('Budget 2027');
    expect(out).toContain('La période commence');
  });
  it('keeps a saved budget when no price is known', async () => {
    h.state = { ...(h.state as object), priceMode: 'manual' };
    const out = await page('2026-11-15', false);
    expect(out).not.toContain('Aucun budget fixé');
    expect(out.slice(out.indexOf('id="budget-card"'))).toContain('renseignez votre contrat ou vos prix');
  });
  it('still says there is none when none was saved', async () => {
    mem.clear();
    expect(await page('2027-01-03')).toContain('Aucun budget fixé');
  });
});

describe('a monthly payment too large (#1120)', () => {
  const real = { monthly: 97, month: 6, count: 11 };
  /** Types a payment in the card « Mensualités » of ⚙ Objectifs, then reads the card again. */
  const type = async (monthly: string) => {
    const { fillGoals } = await import('./views/budget');
    const { cardHandlers, dispatch } = await import('./events');
    const fields: Record<string, string> = { 'plan-monthly': monthly, 'plan-month': '6', 'plan-count': '11' };
    let out = '';
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'money-zone' ? { set outerHTML(v: string) { out = String(v); } } : id in fields ? { value: fields[id] } : null) });
    dispatch(cardHandlers(), 'change', { id: 'plan-monthly', value: monthly });
    fillGoals();
    return out;
  };
  beforeEach(() => void mem.set(LS_PLAN, JSON.stringify(real)));

  it.each(['10000', '12000', '9999.999'])('%s € is refused with a message, and the plan saved before stays', async (eur) => {
    const out = await type(eur);
    expect(JSON.parse(mem.get(LS_PLAN)!)).toEqual(real);
    expect(out).toContain('Mensualité non enregistrée');
    expect(out).toContain('L’ancienne, 97');
  });
  it('the message leaves with the next payment accepted', async () => {
    await type('12000');
    expect(await type('97')).not.toContain('Mensualité non enregistrée');
  });
});
