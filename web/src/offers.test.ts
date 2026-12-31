import { describe, expect, it } from 'vitest';
import { contractPowerLabel } from './offers';

describe('#1241: the power of the comparator', () => {
  it('says when « celle de mon contrat » is only the default', () => {
    expect(contractPowerLabel(6)).toBe('celle de mon contrat');
    expect(contractPowerLabel(undefined)).toBe('celle de mon contrat (aucun saisi : 9 kVA)');
  });
});
