// D101 (#689): the app's cost and the one the collector sends to the AI follow one rule, held by the
// shared cases of __fixtures__/cout-heures-creuses.json (tests/test_cost_rule.py on the other side).
import { describe, expect, it, vi } from 'vitest';
import { type Meta, mergeYear, toRecords } from './aggregate';
import { NO_PRICES, type TariffMap } from './analysis';
import vector from './__fixtures__/cout-heures-creuses.json';

const h = vi.hoisted(() => ({ ds: null as unknown, state: null as unknown }));

vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  activeRooms: () => [],
  onLock: () => {},
}));
vi.mock('./charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => {}, fmtKwh: String }));
vi.mock('./tenant', () => ({ tenant: () => ({ on: false, leaseFrom: null, leaseTo: null }) }));

const { costOf } = await import('./ui');

type Section = Record<string, Record<string, [number, number, number]>>;
type Year = { daily: Record<string, Record<string, number>>; tariffs: Section };

describe('cost of the shared cases', () => {
  it.each(vector.cases)('$name', (c) => {
    const years = Object.entries(c.years as unknown as Record<string, Year>);
    const meta = { contract: [{ from: '2020-01-01', offer: 'edf-trv-hphc', kva: 9 }], rooms: vector.rooms } as unknown as Meta;
    const tariffs: TariffMap = new Map();
    for (const [year, doc] of years) mergeYear(doc.tariffs, year, tariffs);
    for (const days of tariffs.values()) for (const [d, v] of days) days.set(d, [v[0] / 1000, v[1] / 1000, v[2] / 1000]); // Wh → kWh, as data.ts
    const records = toRecords(meta, Object.fromEntries(years.map(([y, d]) => [y, d.daily])));
    const row = { from: '2020-01-01', to: null, kva: 9, fixedYear: 0, ...vector.prices };
    h.ds = { meta, records, tariffs, offers: new Map([['edf-trv-hphc', [row]]]) };
    h.state = { priceMode: 'trve', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9 };
    const priced = records.filter((r) => c.priced.includes(r.room));
    expect(costOf(priced, c.from, c.to, false)).toBeCloseTo(c.eur, 10);
  });
});
