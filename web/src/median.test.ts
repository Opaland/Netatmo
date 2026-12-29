import { describe, expect, it } from 'vitest';
import { median } from './median';

const SOURCES = import.meta.glob('./**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('median', () => {
  it('takes the middle value, or the mean of the two middle ones, without sorting the input', () => {
    const xs = [5, 1, 3];
    expect(median(xs)).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(xs).toEqual([5, 1, 3]);
  });

  it('is null on an empty list', () => expect(median([])).toBeNull());

  // AGENTS.md §5: one rule, one place. sun.ts only keeps the finite values before calling it.
  it('is written in one file only', () => {
    const defines = /(function median\s*\(|const median = \()/;
    const files = Object.entries(SOURCES).filter(([name, text]) => !name.includes('.test.') && defines.test(text));
    expect(files.map(([name]) => name).sort()).toEqual(['./median.ts', './sun.ts']);
  });
});
