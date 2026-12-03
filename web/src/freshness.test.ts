import { describe, expect, it } from 'vitest';
import { RENEW_WARNING_DAYS, freshness, toRenew } from './freshness';
import { type SourceStatus, expiryInfo } from './settings';
import vector from './__fixtures__/renew-cases.json';

// #750: « jeton à renouveler », one rule for the pill, the Accueil, ⚙ Sources and the collector's
// issue (collector/reglages.py to_renew, tests/test_jeton_a_renouveler.py: the same cases).
describe('tokens to renew (#750)', () => {
  it('the threshold of the collector', () => {
    expect(RENEW_WARNING_DAYS).toBe(vector.days);
  });
  for (const c of vector.cases as unknown as { what: string; today: string; sources: Record<string, SourceStatus>; renew: string[] }[]) {
    it(`the shared case « ${c.what} »`, () => {
      expect(toRenew(c.sources, c.today)).toEqual(c.renew);
      // ⚙ Sources says « à renouveler » on exactly these sources
      const shown = Object.entries(c.sources)
        .filter(([, s]) => expiryInfo(s, c.today)?.renew)
        .map(([k]) => k)
        .sort();
      expect(shown).toEqual(c.renew);
    });
  }
});

describe('the header pill (#750)', () => {
  const now = Date.parse('2026-11-09T08:00:00Z');
  it('orange, « à renouveler », before a failing source', () => {
    const f = freshness({ last: '2026-11-08', now, demo: false, today: '2026-11-09', sources: { linky: { ok: '2026-11-01T04:00', error: '2026-11-09T04:00', auth_expired: true } } });
    expect(f).toMatchObject({ level: 'warn', renew: ['linky'], failing: ['linky'], text: 'un jeton à renouveler' });
  });
  it('an expiry within 30 days, without any failure', () => {
    const f = freshness({ last: '2026-11-08', now, demo: false, today: '2026-11-09', sources: { linky: { ok: '2026-11-09T04:00', expires: '2026-12-01' }, ia: { auth_expired: true } } });
    expect(f).toMatchObject({ level: 'warn', renew: ['ia', 'linky'], text: '2 jetons à renouveler' });
    expect(freshness({ last: '2026-11-08', now, demo: false, today: '2026-11-09', sources: { linky: { ok: '2026-11-09T04:00', expires: '2027-12-01' } } }).level).toBe('ok');
  });
  it('the stale data stay red', () => {
    expect(freshness({ last: '2026-11-01', now, demo: false, sources: { ia: { auth_expired: true } } })).toMatchObject({ level: 'bad', renew: ['ia'] });
  });
  it('the incomplete days of État des données (monthStatus), before the estimated ones', () => {
    expect(freshness({ last: '2026-11-08', now, demo: false, month: { estimated: 1, missing: 4 } })).toMatchObject({ level: 'warn', incomplete: 4, text: '4 jours incomplets ce mois-ci' });
    expect(freshness({ last: '2026-11-08', now, demo: false, month: { estimated: 0, missing: 1 } }).text).toBe('1 jour incomplet ce mois-ci');
  });
});
