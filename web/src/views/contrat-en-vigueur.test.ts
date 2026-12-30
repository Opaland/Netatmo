// #1190: on the day of a new contract, the readings stop the day before: what says « en vigueur » or « actuel »
// follows today's contract, what is already consumed keeps the contract of its days.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractPeriod } from '../offers';

const h = vi.hoisted(() => ({ ds: null as unknown, state: {} as Record<string, unknown> }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  rawDataset: () => h.ds,
  activeRooms: () => (h.ds as { meta: { rooms: unknown[] } }).meta.rooms,
  datasetDoc: () => ({ get: () => null, status: () => 'loaded' }),
  onDatasetLoaded: () => undefined,
  onLock: () => undefined,
  rerender: () => undefined,
}));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }) }));
vi.stubGlobal('document', { documentElement: {}, getElementById: () => null });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const { gestes } = await import('./gestes');
const { intuisContractLine } = await import('./devices-quality');
const { heatingPrice } = await import('./setpoint');
const { currentHcHp } = await import('./waterheater');
const { mountDepart } = await import('./depart');

const old: ContractPeriod = { from: '2025-10-14', kva: 9, offer: 'edf-trv-hphc' } as ContractPeriod;
const next: ContractPeriod = { from: '2027-02-01', kva: 6, offer: 'edf-trv-base' } as ContractPeriod;
const row = (kva: number, fixedYear: number, hc: number, hp: number) => ({ from: '2020-01-01', to: null, kva, fixedYear, hc, hp });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const pmax = new Map<string, number>();
  for (let i = 0; i < 360; i++) pmax.set(new Date(Date.UTC(2027, 0, 31 - i)).toISOString().slice(0, 10), 4);
  h.state = { priceMode: 'trve', prices: {}, contracts: [old, next], contractLocalEdit: false, kva: 9, cat: 'all', rooms: null };
  h.ds = {
    source: 'data', pmax, records: [], tariffs: new Map(), weather: null, devices: null, linky: new Map(), trve: [{}], tempo: { rows: [], days: new Map() },
    offers: new Map([['edf-trv-hphc', [row(9, 200, 0.15, 0.2), row(6, 150, 0.15, 0.2)]], ['edf-trv-base', [row(9, 190, 0.18, 0.18), row(6, 140, 0.18, 0.18)]]]),
    meta: { rooms: [], first_day: '2025-10-14', last_day: '2027-01-31', intuis_contract: { tariff_option: 'hp_hc', kva: 9 } },
  };
});
afterEach(() => void vi.useRealTimers());

describe('le jour d’un changement de contrat', () => {
  const on = (day: Date) => {
    vi.setSystemTime(day);
    return { gestes: gestes().map((g) => g.title), intuis: intuisContractLine(), heating: heatingPrice(), consumed: currentHcHp()!.hp };
  };
  it('la veille, l’ancien contrat est celui en vigueur', () => {
    const x = on(new Date(2027, 0, 31, 12));
    expect(x.gestes).toEqual(['Baisser la puissance souscrite à 6 kVA']);
    expect(x.intuis).toContain('Conforme au contrat en vigueur');
    expect(x.heating).toBeCloseTo(0.185, 9); // the share supposed without any tariff detail
  });
  it('le jour même, plus rien ne conseille la puissance déjà prise, et les prix actuels sont les nouveaux', () => {
    const x = on(new Date(2027, 1, 1, 8));
    expect(x.gestes).toEqual([]);
    expect(x.intuis).toContain('diffère du contrat en vigueur');
    expect(x.heating).toBeCloseTo(0.18, 9);
    expect(x.consumed).toBeCloseTo(0.2, 9); // the days read are the old contract's
  });
  it('un départ à venir : l’eau chaude au prix du jour, pas à celui du dernier relevé', () => {
    vi.setSystemTime(new Date(2027, 1, 1, 8));
    Object.assign(h.ds as object, { temps: new Map(), records: [{ day: '2027-01-31', room: 'w', cat: 'water_heater', kwh: 5 }] });
    const offers = (h.ds as { offers: Map<string, unknown> }).offers;
    const water = (base: number) => {
      offers.set('edf-trv-base', [row(6, 140, base, base)]);
      const els: Record<string, { value: string; innerHTML: string; hidden: boolean; addEventListener: () => void }> = {};
      const el = (k: string) => (els[k] ??= { value: { '#dep-from': '2027-02-02', '#dep-to': '2027-03-02', '#dep-left': '12' }[k] ?? '', innerHTML: '', hidden: false, addEventListener: () => undefined });
      mountDepart({ isConnected: true, removeAttribute: () => undefined, innerHTML: '', querySelector: el } as unknown as HTMLElement);
      return /Chauffe-eau coupé[\s\S]*?<dd class="num">([^<]*)/.exec(els['#dep-result'].innerHTML)![1];
    };
    const one = Number(water(1).replace(/\D/g, ''));
    expect(one).toBeGreaterThan(10); // kWh × 1 €
    expect(Number(water(2).replace(/\D/g, '')) / one).toBeCloseTo(2, 1);
  });
});
