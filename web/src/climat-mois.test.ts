// D102: the threshold of a month « à climat égal » is the same in the app (Questions types) and in the
// facts the collector sends to the AI (collector/insights.py): one value, the same cases on both sides
// (tests/test_climat_mois.py).
import { describe, expect, it } from 'vitest';
import shared from './__fixtures__/climat-mois.json';
import { perDjuChange } from './aggregate';
import { MONTH_MIN_DJU } from './questions';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

describe('D102 : un seul seuil mensuel « à climat égal »', () => {
  it('même valeur que collector/climat.json', () => {
    const file = JSON.parse(readFileSync(new URL('../../collector/climat.json', import.meta.url), 'utf8'));
    expect(MONTH_MIN_DJU).toBe(file.month_min_dju);
  });
  it.each(shared.cas)('$nom', (c) => {
    const p = perDjuChange(c.kwh, c.dju, c.kwh_avant, c.dju_avant, MONTH_MIN_DJU);
    expect(p === null ? null : Math.round(p)).toBe(c.evolution);
  });
});
