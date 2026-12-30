// « Isolation, à titre indicatif »: no grade from a slope the cold does not explain (made-up slopes).
import { describe, expect, it, vi } from 'vitest';

vi.mock('../app', () => ({ ds: null, activeRooms: () => [] }));
vi.mock('../ui', () => ({ esc: (s: string) => s, lastDay: () => '2026-11-08', nf0: new Intl.NumberFormat('fr-FR') }));
vi.mock('../lazy', () => ({ lazyCard: () => null }));
vi.mock('./wood-state', () => ({ stoveRooms: () => [] }));
vi.mock('./offline-rooms', () => ({ completedYear: () => null }));

import type { SeasonSignatures } from '../indoorsig';
import { isolationBlock } from './isolation';

describe('the insulation is judged only when the heating follows the cold', () => {
  const sig = (slope: number, slopeCi: [number, number]) => ({ season: '2025-2026', days: 100, outdoor: { slope, intercept: 0, r2: 0, n: 100, slopeCi, threshold: null, thresholdCi: null }, indoor: null }) as unknown as SeasonSignatures;
  const block = (s: SeasonSignatures, alone: SeasonSignatures[] | null = null) => isolationBlock(true, [s], alone, 2026, 60);
  it('a slope the wrong way, or not told from 0, gives no W/°C and no grade', () => {
    for (const s of [sig(3, [-1, 7]), sig(4, [1, 7]), sig(-4, [-9, 1])]) {
      expect(block(s)).toContain('non calculées');
      expect(block(s)).not.toMatch(/mal isolé<|≈/);
    }
  });
  it('a clear slope is graded; the electricity alone is written only when clear too', () => {
    const good = sig(-2.4, [-2.6, -2.2]);
    expect(block(good, [good])).toContain('Électricité seule : 100 W/°C');
    expect(block(good, [sig(-1, [-3, 1])])).not.toContain('Électricité seule');
    expect(block(good)).toContain('<strong>bien isolé</strong>');
  });
});
