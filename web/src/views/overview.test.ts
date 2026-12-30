// « Consommation en détail », by room: a room switched off on purpose uses 0, a room without a reading is not measured.
import { describe, expect, it, vi } from 'vitest';
import { type DayRecord, addDays } from '../aggregate';
import { NO_PRICES } from '../analysis';
import type { Dataset } from '../data';
import { householdView } from '../household';

const h = vi.hoisted(() => ({ ds: null as unknown, raw: null as unknown, state: null as unknown, charts: [] as unknown[] }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  rawDataset: () => h.raw,
  rawRooms: () => (h.raw as Dataset).meta.rooms,
  activeRooms: () => (h.ds as Dataset).meta.rooms,
  datasetDoc: () => ({ get: () => null, status: () => 'loaded' }),
  onDatasetLoaded: () => undefined,
  onLock: () => undefined,
  rerender: () => undefined,
}));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, fmtKwh: String, barChart: (_el: unknown, o: unknown) => h.charts.push(o) }));
vi.stubGlobal('document', { documentElement: {}, getElementById: () => ({ innerHTML: '' }) });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const { renderOverview } = await import('./overview');

/** The last bars of each room, by month: the living room read all along, each bedroom until its day. */
function bars(until: Record<string, string>, stopped: Record<string, string>, grouped: boolean) {
  const records: DayRecord[] = [];
  for (let day = '2026-01-01'; day <= '2026-04-30'; day = addDays(day, 1))
    for (const room of ['salon', 'parents', 'enfant']) if (day <= (until[room] ?? '2026-04-30')) records.push({ day, room, cat: 'heating', kwh: 1 });
  const raw = {
    source: 'data', records, weather: null, temps: new Map(), linky: new Map(), offers: new Map(), tariffs: new Map(), estimated: new Set(), devices: null, station: null, trve: [],
    meta: {
      first_day: '2026-01-01', last_day: '2026-04-30', years: [2026],
      stopped_rooms: Object.entries(stopped).map(([room, from]) => ({ room, from, reason: 'poele', label: '' })),
      rooms: [['salon', 'Salon'], ['parents', 'Chambre parents'], ['enfant', 'Chambre enfant']].map(([id, name]) => ({ id, name, category: 'heating', module_types: [] })),
    },
  } as unknown as Dataset;
  h.state = { priceMode: 'manual', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all', split: 'room', gran: 'month', period: 'all' };
  h.raw = raw;
  h.ds = grouped ? householdView(raw) : raw;
  h.charts = [];
  renderOverview({ innerHTML: '' } as HTMLElement, (h.ds as Dataset).records);
  return Object.fromEntries((h.charts[0] as { series: { name: string; data: (number | null)[] }[] }).series.map((s) => [s.name, s.data]));
}

describe('une chambre arrêtée exprès (#1190)', () => {
  const both = { parents: '2026-02-28', enfant: '2026-02-28' };
  it('ne fait pas compter 0 pour l’autre chambre, sans relevé', () => {
    const stopped = { parents: '2026-03-01' };
    expect(bars(both, stopped, false)).toEqual({ Salon: [31, 28, 31, 30], 'Chambre parents': [31, 28, 0, 0], 'Chambre enfant': [31, 28, null, null] });
    expect(bars(both, stopped, true)).toEqual({ Salon: [31, 28, 31, 30], Chambres: [62, 56, null, null] });
  });
  it('toutes arrêtées : 0, à partir de la dernière', () => {
    expect(bars(both, { parents: '2026-03-01', enfant: '2026-04-01' }, true).Chambres).toEqual([62, 56, null, 0]);
  });
});
