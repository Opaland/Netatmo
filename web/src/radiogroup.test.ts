// #741 (WAI-ARIA APG « Radio Group », WCAG 4.1.2 and 2.1.1): every segmented control is drawn by
// seg() and moved by the keys of radioStep(), in one place (AGENTS.md §5). The keys themselves,
// in a browser, are walked by e2e/demo.mjs (one Tab stop per group, → checks the next one).
import { describe, expect, it } from 'vitest';
import { radioStep, seg } from './components';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
};
const src = new URL('./', import.meta.url);

describe('radioStep', () => {
  it('→ and ↓ go to the next option, wrapping from the last to the first', () => {
    expect(radioStep('ArrowRight', 0, 4)).toBe(1);
    expect(radioStep('ArrowDown', 2, 4)).toBe(3);
    expect(radioStep('ArrowRight', 3, 4)).toBe(0);
    expect(radioStep('ArrowDown', 3, 4)).toBe(0);
  });
  it('← and ↑ go to the previous option, wrapping from the first to the last', () => {
    expect(radioStep('ArrowLeft', 2, 4)).toBe(1);
    expect(radioStep('ArrowUp', 1, 4)).toBe(0);
    expect(radioStep('ArrowLeft', 0, 4)).toBe(3);
    expect(radioStep('ArrowUp', 0, 3)).toBe(2);
  });
  it('Début and Fin go to the first and the last option', () => {
    expect(radioStep('Home', 2, 4)).toBe(0);
    expect(radioStep('End', 1, 4)).toBe(3);
  });
  it('leaves the other keys (Tab, Entrée, Espace, letters) and an empty group alone', () => {
    for (const k of ['Tab', 'Enter', ' ', 'a', 'PageDown', 'Escape']) expect(radioStep(k, 1, 4)).toBeNull();
    expect(radioStep('ArrowRight', 0, 0)).toBeNull();
    expect(radioStep('ArrowRight', -1, 3)).toBeNull();
  });
});

describe('seg: one Tab stop per group (roving tabindex)', () => {
  const stops = (h: string) => [...h.matchAll(/aria-checked="(true|false)" tabindex="(-1|0)"/g)].map((m) => [m[1], m[2]]);
  it('the checked option only is in the Tab order', () => {
    const h = seg('home', 'month', [['week', 'Semaine'], ['month', 'Mois'], ['year', 'Année']], 'Période');
    expect(stops(h)).toEqual([
      ['false', '-1'],
      ['true', '0'],
      ['false', '-1'],
    ]);
  });
  it('with nothing checked, the first option is (the group stays reachable)', () => {
    const h = seg('goal', '', [['5', '−5 %'], ['10', '−10 %']], 'Objectif');
    expect(stops(h)).toEqual([
      ['false', '0'],
      ['false', '-1'],
    ]);
  });
});

describe('role="radio" is written by seg() only', () => {
  it('no view builds a radio group of its own (it would have neither the Tab stop nor the keys)', () => {
    const files = [
      ...readdirSync(src).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')),
      ...readdirSync(new URL('views/', src))
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .map((f) => `views/${f}`),
    ];
    const writers = files.filter((f) => /role="radio(group)?"/.test(readFileSync(new URL(f, src), 'utf8')));
    expect(writers).toEqual(['components.ts']);
  });
});
