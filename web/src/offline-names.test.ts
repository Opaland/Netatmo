// D172: how the rooms left out of a comparison are named (views/offline-rooms.ts). Fictitious rooms.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: { roomMap: new Map([['c1', 'g'], ['c2', 'g']]), meta: {}, records: [] } }));
vi.mock('./app', () => ({
  ds: h.ds,
  rawDataset: () => h.ds,
  datasetDoc: () => ({}),
  onDatasetLoaded: () => {},
  onLock: () => {},
  activeRooms: () => [
    { id: 'g', name: 'Chambres' },
    { id: 's', name: 'Salon' },
  ],
}));
vi.mock('./charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, fmtKwh: String }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { roomNamesOf } = await import('./views/offline-rooms');

describe('the names of the rooms left out', () => {
  it('a grouped bedroom goes by its group, in part when another one stays', () => {
    expect(roomNamesOf(['c1'])).toBe('Chambres (en partie)');
    expect(roomNamesOf(['c1', 'c2', 's'])).toBe('Chambres, Salon');
  });
});
