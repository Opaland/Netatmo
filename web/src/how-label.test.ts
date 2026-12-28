// #692: « Comment c’est calculé » was written with two apostrophes, the straight one on some screens.
// One spelling, the typographic one, in every source and e2e script.
import { describe, expect, it } from 'vitest';

const sources = {
  ...(import.meta.glob('./**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  ...(import.meta.glob('../e2e/*.mjs', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
};
/** The straight apostrophe, also as written escaped in a quoted string. */
const STRAIGHT = /Comment c\\?'est calculé/;

describe('« Comment c’est calculé »', () => {
  it('is read in the views', () => expect(Object.keys(sources).length).toBeGreaterThan(100));
  it('is never written with a straight apostrophe', () => {
    expect(Object.entries(sources).filter(([name, text]) => !name.endsWith('how-label.test.ts') && STRAIGHT.test(text)).map(([name]) => name)).toEqual([]);
  });
});
