// judgedOut is kept from one card to the next: the same days for the same data, and never those of another home.
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: null as unknown }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  state: {},
  rawDataset: () => h.ds,
  activeRooms: () => [],
  onDatasetChange: () => {},
  onDatasetLoaded: () => {},
  onLock: () => {},
  rerender: () => {},
  setState: () => {},
  setData: () => {},
}));

import type { DayRecord } from './aggregate';
import { judgedOut } from './views/quality';

const rec = (day: string): DayRecord => ({ day, room: 'a', cat: 'heating', kwh: 1 });

it('les jours à ne pas juger : gardés pour les mêmes données, recalculés si la période ou les données changent', () => {
  const records = ['2026-01-01', '2026-01-02', '2026-01-04', '2026-01-06'].map(rec);
  h.ds = { records, estimated: new Set(), meta: {} };
  const all = judgedOut(records, '0000-01-01', '2026-01-06');
  expect([...all]).toEqual(['2026-01-03', '2026-01-05']);
  expect(judgedOut(records, '0000-01-01', '2026-01-06')).toBe(all);
  expect([...judgedOut(records, '2026-01-04', '2026-01-06')]).toEqual(['2026-01-05']);
  h.ds = { records, estimated: new Set(['a|2026-01-06']), meta: {} };
  expect([...judgedOut(records, '2026-01-04', '2026-01-06')].sort()).toEqual(['2026-01-05', '2026-01-06']);
});
