import { describe, expect, it } from 'vitest';
import { peakLimit } from './ev';

describe('#1241: the power the charge is compared with', () => {
  it('is dated, not said to be today’s', () => {
    expect(peakLimit(9, false, '8 novembre 2026')).toBe('puissance souscrite (9 kVA au 8 novembre 2026)');
    expect(peakLimit(6, true, 'x')).toBe('puissance simulée (6 kVA)');
  });
});
