// « Comment c’est calculé » of the invoice check says the calculation made: the lost days, the prices used.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: null as unknown, state: { priceMode: 'trve', prices: { base: { hp: 0.2, hc: 0.2 } }, contracts: [], contractLocalEdit: false, kva: 9 } }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  state: h.state,
  activeRooms: () => [],
  onLock: () => undefined,
  onDatasetLoaded: () => undefined,
  datasetDoc: () => ({ get: () => null, status: () => 'ready', reset: () => undefined }),
}));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => undefined, fmtKwh: String }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }) }));
vi.mock('../local-store', () => ({ loadNote: () => Promise.resolve([]), saveNote: () => Promise.resolve(true) }));

const { fillInvoice } = await import('./invoice');

async function words(priceMode: string): Promise<string> {
  h.state.priceMode = priceMode;
  h.ds = {
    source: 'test',
    meta: { last_day: '2026-12-30', rooms: [] },
    records: [],
    tariffs: new Map(),
    linky: new Map([['2026-12-30', 10]]),
    offers: new Map([['edf-trv-hphc', [{ from: '2020-01-01', to: null, kva: 9, fixedYear: 200, hp: 0.21, hc: 0.15 }]]]),
  };
  const zone = { outerHTML: '' };
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'invoice-zone' ? zone : null) });
  await fillInvoice();
  return zone.outerHTML;
}

describe('recouper avec une facture : le calcul dit', () => {
  it('un jour sans relevé : les mêmes jours d’une année passée d’abord', async () => {
    expect(await words('trve')).toContain('Un jour sans relevé compte comme les mêmes jours d’une année passée');
  });

  it('le tarif réglementé n’est nommé que s’il sert', async () => {
    expect(await words('trve')).toContain('tarif réglementé');
    const own = await words('manual');
    expect(own).toContain('aux prix que vous avez saisis');
    expect(own).not.toContain('tarif réglementé');
  });
});
