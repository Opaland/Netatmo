// The card shown instead of an anonymised report that would hold a name quotes that name: it is
// for the screen only, never for paper.
import { describe, expect, it, vi } from 'vitest';

// a room named like a word the report writes: the leak check refuses to show the report
const h = vi.hoisted(() => ({ first: '2025-01-01', costOf: vi.fn(() => null) }));
const room = { id: 'r1', name: 'Période', category: 'heating' };
vi.mock('../app', () => ({
  ds: {
    meta: { home: { id: 'h', name: 'Maison' }, rooms: [{ id: 'r1', name: 'Période' }], years: [2025] },
    records: [{ day: '2025-01-01', room: 'r1', cat: 'heating', kwh: 1 }],
    weather: null,
    station: null,
    estimated: new Set(),
    linky: new Map(),
    pmax: new Map(),
    offers: new Map(),
    tempo: { rows: [], days: {} },
  },
  activeRooms: () => [room],
}));
vi.mock('../ui', () => ({
  contracts: () => [],
  costOf: h.costOf,
  esc: (s: string) => s,
  firstDay: () => h.first,
  lastDay: () => '2025-12-31',
  offCol: () => '',
  yearColor: () => '',
}));
vi.mock('../charts', () => ({ escapeHtml: (s: string) => s, cssVar: () => '', disposeAll: () => undefined }));
vi.mock('../report-sections', () => ({ offersForYear: () => null, offersSectionHtml: () => '', pmaxForYear: () => null, pmaxSectionHtml: () => '' }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }), leaseWindow: () => null }));
vi.mock('./offline-rooms', () => ({ comparedYears: () => null }));
vi.mock('./report', () => ({ monthsChart: () => undefined, daysReadNote: () => '', yearComparison: () => ({ climate: null }) }));

describe('rapport anonymisé refusé (il contiendrait un nom)', () => {
  it('la carte qui cite le nom ne s’imprime pas', async () => {
    const { renderAnonymised } = await import('./annual-share');
    const view = { innerHTML: '' };
    renderAnonymised(view as unknown as HTMLElement, 2025, () => undefined);
    expect(String(view.innerHTML)).toMatch(/il contiendrait «\sPériode\s»/);
    expect(String(view.innerHTML)).toMatch(/^<section class="card report no-print">/);
  });
});

describe('coût du rapport anonymisé (#1222)', () => {
  it.each([
    ['2025-06-01', '2025-06-01'], // data started in June: no subscription before it, as in the full report
    ['2023-03-01', '2025-01-01'],
  ])('données depuis le %s : compté depuis le %s', async (first, from) => {
    h.first = first;
    h.costOf.mockClear();
    const { renderAnonymised } = await import('./annual-share');
    renderAnonymised({ innerHTML: '' } as unknown as HTMLElement, 2025, () => undefined);
    expect(h.costOf).toHaveBeenCalledWith(expect.anything(), from, '2025-12-31', true);
  });
});
