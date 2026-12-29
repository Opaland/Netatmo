import { describe, expect, it } from 'vitest';
import { OFFERS } from './offers';
import { contractJson, resolveContract, sameContract, validContract } from './contract';

const shared = [
  { from: '2022-01-01', offer: 'edf-trv-hphc', kva: 12 },
  { from: '2025-10-14', offer: 'edf-trv-hphc', kva: 9 },
];
const local = [{ from: '2022-01-01', offer: 'edf-trv-hphc', kva: 9 }];

describe('shared contract (S-12.1)', () => {
  it('applies the shared contract on a device without one', () => {
    const r = resolveContract(shared, [], false, '2022-01-01', 9);
    expect(r).toMatchObject({ source: 'shared', differs: false, shared: true });
    expect(r.periods).toEqual(shared);
  });

  it('wins over a different local contract, and says so', () => {
    const r = resolveContract(shared, local, false, '2022-01-01', 9);
    expect(r.source).toBe('shared');
    expect(r.periods[0].kva).toBe(12);
    expect(r.differs).toBe(true);
  });

  it('a local edit made on purpose stays on this device, flagged as not shared', () => {
    const r = resolveContract(shared, local, true, '2022-01-01', 9);
    expect(r).toMatchObject({ source: 'local', differs: true, shared: true });
    expect(r.periods).toEqual(local);
  });

  it('falls back to the local contract, then to a default', () => {
    expect(resolveContract(undefined, local, false, '2022-01-01', 9)).toMatchObject({ source: 'local', shared: false, differs: false });
    const d = resolveContract(null, [], false, '2021-03-01', 6);
    expect(d.source).toBe('default');
    expect(d.periods).toEqual([{ from: '2021-03-01', offer: 'edf-trv-hphc', kva: 6 }]);
  });

  it('lists the local periods by date, even saved with a change to come before the current one (#1223)', () => {
    const saved = [shared[0], { from: '2027-02-01', offer: 'edf-trv-base', kva: 6 }, shared[1]];
    expect(resolveContract(null, saved, false, '2022-01-01', 9).periods.map((p) => p.from)).toEqual(['2022-01-01', '2025-10-14', '2027-02-01']);
  });

  it('ignores a malformed shared contract', () => {
    expect(validContract([{ from: '2022-01-01', offer: 'inconnue', kva: 9 }])).toBeNull();
    expect(validContract([{ from: '2022-01-01', offer: 'edf-trv-base', kva: 10 }])).toBeNull();
    expect(validContract({})).toBeNull();
    expect(resolveContract([{ from: 'x' }], local, false, '2022-01-01', 9).source).toBe('local');
  });

  it('writes sorted periods with only the three fields', () => {
    const messy = [{ ...shared[1], extra: 1 }, shared[0]] as typeof shared;
    expect(JSON.parse(contractJson(messy))).toEqual(shared);
    expect(sameContract(messy, shared)).toBe(true);
    expect(sameContract(local, shared)).toBe(false);
  });
});

describe('#855, #860 : le numéro d’une offre est écrit dans les contrats des foyers', () => {
  it('une offre publiée ne change jamais de numéro : ses périodes seraient retirées sans rien dire', () => {
    // a new offer is added to this list; a line is never edited nor removed (rename the label instead)
    const published = ['edf-trv-hphc', 'edf-trv-base'];
    expect(OFFERS.map((o) => o.id)).toEqual(expect.arrayContaining(published));
    expect(OFFERS.filter((o) => !published.includes(o.id)).map((o) => o.id)).toEqual([]);
  });
});
