// #1064: on the first of a month the partial month is one day, not « du 1er au 1 ».
import { expect, it } from 'vitest';
import { explainSentence, type Explanation } from './explain';

it('says « le 1er » on the first day of the month', () => {
  const e = { month: '2026-11', refFrom: '2025-11-01', to: '2026-11-01', partial: true, basis: 'rooms', pct: 0, delta: 0, steps: [] };
  expect(explainSentence(e as unknown as Explanation)).toContain('(le 1er)');
});
