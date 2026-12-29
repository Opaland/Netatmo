// #794: the off-peak share of a day under the typed ranges is computed here and in the collector
// (collector/offpeak.py): both are held to the same cases (AGENTS.md §5).
import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/offpeak-typed.json';
import { type TypedRange, offPeakJson, resolveOffPeak, shareOn } from './offpeak';

describe('heures creuses saisies : la même part que la collecte', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const got = shareOn(resolveOffPeak(null, c.typed as TypedRange[]), c.day);
    got.forEach((v, i) => expect(v, `demi-heure ${i}`).toBeCloseTo(c.share[i], 5));
  });
});

it('le secret ne porte que les plages, sans champ inconnu ni plage invalide', () => {
  const typed = [{ from: 60, to: 420, since: '2027-04-01', season: 'summer', note: 'x' }, { from: 5, to: 5 }] as TypedRange[];
  expect(JSON.parse(offPeakJson(typed))).toEqual([{ from: 60, to: 420, since: '2027-04-01', season: 'summer' }]);
});
