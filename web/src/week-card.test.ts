// #782 (L1): the card « Cette semaine » says the gap of an unusual day against the expected it shows,
// bounded to 0 (shownGap, analysis.ts), never against a fit that expects less than nothing.
import { describe, expect, it, vi } from 'vitest';
import type { WeekSummary } from './week';

// app.ts reads #app when it loads; the card's text needs no page (as lazy.test.ts)
vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, addEventListener: () => undefined, documentElement: { dataset: {} } });
const { weekHtml } = await import('./views/week');

const week = (expected: number): WeekSummary => ({
  from: '2026-11-02',
  to: '2026-11-08',
  beforeFrom: '2025-11-02',
  beforeTo: '2025-11-08',
  kwh: 60,
  eur: null,
  climate: 4,
  noClimate: null,
  unusual: [{ day: '2026-11-05', kwh: 4, expected, z: 3.1 }],
});

/** The text of the unusual day's line, tags removed, every space a plain one. */
const said = (w: WeekSummary) => /<li>(.*?)<\/li>/.exec(weekHtml(w))![1].replace(/<[^>]+>/g, '').replace(/\s/g, ' ');

describe('Cette semaine : l’écart d’un jour inhabituel (#782, L1)', () => {
  it('un attendu négatif : 0 kWh attendu et un écart de +4, jamais +5,5', () => {
    const text = said(week(-1.5));
    expect(text).toMatch(/4 kWh de chauffage pour 0 kWh attendus \(\+4 kWh\)/);
    expect(text).not.toMatch(/5,5/);
  });
  it('un attendu positif : l’écart ordinaire', () => {
    expect(said(week(1.5))).toMatch(/pour 1,5 kWh attendus \(\+2,5 kWh\)/);
  });
});
