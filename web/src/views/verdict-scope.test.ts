// #1221: a room's change is never taken between euros and kWh, when one of the two years has no price.
import { describe, expect, it, vi } from 'vitest';
import type { DayRecord } from '../aggregate';

const h = vi.hoisted(() => ({ price: (_from: string): number | null => 0.2 }));
vi.mock('../app', () => ({ ds: {} }));
vi.mock('../ui', () => ({
  costAvailable: () => true,
  costOf: (rs: DayRecord[], from: string, to: string) => {
    const p = h.price(from);
    return p === null ? null : rs.reduce((s, r) => s + (r.day >= from && r.day <= to ? r.kwh * p : 0), 0);
  },
}));
vi.mock('./offline-rooms', () => ({ comparableRecords: () => null, offlineInfo: () => ({ lost: new Map() }), referenceLeftOut: () => null }));
const { roomChange } = await import('./verdict-scope');

const mine: DayRecord[] = [
  { day: '2025-01-10', room: 'r1', cat: 'heating', kwh: 10 },
  { day: '2026-01-10', room: 'r1', cat: 'heating', kwh: 12 },
];

describe('évolution d’une pièce', () => {
  it.each([
    ['prix les deux années', () => 0.2],
    ['prix inconnu l’an dernier', (from: string) => (from < '2026' ? null : 0.2)],
    ['prix inconnu cette année', (from: string) => (from < '2026' ? 0.2 : null)],
    ['aucun prix', () => null],
  ])('%s : +20 %%', (_what, price) => {
    h.price = price;
    expect(roomChange(mine, '2026-01-01', '2026-01-31')).toBeCloseTo(20, 9);
  });
});
