// #1200: the card follows the offer in force today, not the ranges read or typed under another one.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ContractPeriod } from '../offers';

const h = vi.hoisted(() => ({ ds: null as unknown, state: {} as Record<string, unknown> }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  activeRooms: () => [],
  onLock: () => undefined,
}));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => undefined }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }) }));
vi.mock('./offpeak-state', async () => {
  const { parseHcRanges, resolveOffPeak } = await import('../offpeak');
  return { offPeakNow: () => resolveOffPeak(null, parseHcRanges([{ from: '22:00', to: '06:00' }])) };
});

const zone = { innerHTML: '', isConnected: true, replaceChildren: () => shown('') };
const shown = (innerHTML: string) => void Object.assign(zone, { innerHTML });
vi.stubGlobal('document', { addEventListener: () => undefined, getElementById: () => zone });
vi.stubGlobal('window', { setTimeout: () => 0 });
const { mountMachine } = await import('./machine');

const hphc: ContractPeriod = { from: '2022-01-01', offer: 'edf-trv-hphc', kva: 18 };
const base = (from: string): ContractPeriod => ({ from, offer: 'edf-trv-base', kva: 18 });
const row = (kva: number) => ({ from: '2020-01-01', to: null, kva, fixedYear: 200, hc: 0.2, hp: 0.2 });
/** The card at 23 h in Paris on 29/12/2026; no offer has a price at 18 kVA. */
function card(contracts: ContractPeriod[], priceMode = 'trve') {
  h.ds = {
    source: 'data',
    meta: { home: { timezone: 'Europe/Paris' }, first_day: '2022-01-01', last_day: '2026-12-28', rooms: [] },
    records: [],
    tariffs: new Map(),
    offers: new Map([['edf-trv-hphc', [row(9)]], ['edf-trv-base', [row(9)]]]),
  };
  h.state = { priceMode, prices: { base: null, t1: null, t2: null, sub: null }, contracts, contractLocalEdit: false, kva: 9 };
  shown('avant');
  mountMachine([]);
  return String(zone.innerHTML);
}
beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-29T22:00:00Z') }));
afterEach(() => vi.useRealTimers());

it('rien avec un contrat Base sans prix connu, malgré d’anciennes plages', () => {
  expect(card([hphc, base('2026-12-29')])).toBe('');
});
it('l’offre du jour décide, pas un changement à venir ; les prix saisis n’ont pas d’offre', () => {
  expect(card([hphc, base('2026-12-30')])).toContain('Heures creuses maintenant');
  expect(card([base('2022-01-01')], 'manual')).toContain('Heures creuses maintenant');
});
