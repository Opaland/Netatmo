// D181 (#860): the id of an offer is written in the contract of each device (pref.contracts) and in the
// shared one (CONTRACT_JSON). An id renamed or removed makes the period that carries it unreadable: it is
// dropped, and the one before silently lasts longer, with its prices. So a published id stays: change
// the label or the file, or map the old id to the new one in validPeriod, then update this list.
import { describe, expect, it } from 'vitest';
import { validContract } from './contract';

const PUBLISHED = ['edf-trv-hphc', 'edf-trv-base'];

describe('D181: an offer already published stays readable', () => {
  it('a contract saved with each published id is still read', () => {
    for (const offer of PUBLISHED) expect(validContract([{ from: '2024-01-01', offer, kva: 9 }]), offer).toHaveLength(1);
  });
});
