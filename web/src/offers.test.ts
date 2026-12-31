import { describe, expect, it } from 'vitest';
import { resolveContract } from './contract';
import { type ContractPeriod, contractPowerLabel } from './offers';

describe('#1241: the power of the comparator', () => {
  const label = (local: ContractPeriod[]) => {
    const r = resolveContract(null, local, false, '2026-01-01', 0);
    return contractPowerLabel(r.source, r.periods[0].kva);
  };
  it('says when « celle de mon contrat » is only the default', () => {
    expect(label([{ from: '2026-01-01', offer: 'edf-trv-base', kva: 6 }])).toBe('celle de mon contrat');
    expect(label([])).toBe('celle de mon contrat (aucun saisi : 9 kVA)');
  });
});
