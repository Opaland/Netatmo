import { describe, expect, it } from 'vitest';
import { type Hourly, readSpan } from './analysis';

describe('#1241: the dates of the typical day', () => {
  it('are those of the hours read, not the period asked', () => {
    const hourly: Hourly = new Map([['a', new Map([['2026-03-05T09', 1], ['2026-03-02T08', 1], ['2026-04-01T08', 1]])], ['b', new Map([['2026-03-01T08', 1]])]]);
    expect(readSpan(hourly, new Set(['a']), '2026-01-01', '2026-03-31')).toEqual(['2026-03-02', '2026-03-05']);
    expect(readSpan(hourly, new Set(['c']), '2026-01-01', '2026-03-31')).toBeNull();
  });
});
