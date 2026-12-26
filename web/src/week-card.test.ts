// #782 (L1): the card « Cette semaine » says the gap of an unusual day against the expected it shows,
// bounded to 0 (shownGap, analysis.ts), never against a fit that expects less than nothing.
import { describe, expect, it, vi } from 'vitest';
import type { WeekForecast } from './forecast';
import type { WeekSummary } from './week';

// app.ts reads #app when it loads; the card's text needs no page (as lazy.test.ts)
vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, addEventListener: () => undefined, documentElement: { dataset: {} } });
const { aheadHtml, weekHtml } = await import('./views/week');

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

// #799: « Les jours qui viennent », in the same fold
const ahead = (past: WeekForecast['past']): WeekForecast => ({
  from: '2026-11-09',
  to: '2026-11-15',
  days: Array.from({ length: 7 }, (_, i) => ({ day: `2026-11-${String(9 + i).padStart(2, '0')}`, mean: 4, kwh: 30 })),
  kwh: 210,
  low: 180,
  high: 240,
  mean: 4,
  season: '2026-2027',
  past,
});
const text = (h: string) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

describe('Cette semaine : les jours qui viennent (#799)', () => {
  it('les kWh, les euros au prix donné, la fourchette et les dates', () => {
    const t = text(aheadHtml(ahead(null), 0.2, '2026-11-09'));
    expect(t).toMatch(/Les jours qui viennent du 9 au 15 nov\./);
    expect(t).toMatch(/≈ 210 kWh de chauffage attendus · ≈ 42 € au prix actuel/);
    expect(t).toMatch(/Entre 180 kWh et 240 kWh \(fourchette à 95 %\)\. 4,0 °C annoncés en moyenne dehors\./);
    expect(t).toMatch(/saison 2026–2027/);
    expect(t).toMatch(/relevée le 9 novembre 2026/);
  });
  it('sans prix : des kWh seulement ; sans jour de relevé : pas de date inventée', () => {
    const t = text(aheadHtml(ahead(null), null, null));
    expect(t).not.toMatch(/€/);
    expect(t).not.toMatch(/relevée le/);
  });
  it('face aux mêmes jours écoulés : les températures, et l’écart en % quand il y a eu du chauffage', () => {
    expect(text(aheadHtml(ahead({ kwh: 150, mean: 9 }), null, null))).toMatch(/4,0 °C annoncés en moyenne dehors, contre 9,0 °C ces 7 derniers jours : \+40 % de chauffage attendu\./);
    expect(text(aheadHtml(ahead({ kwh: 300, mean: 1 }), null, null))).toMatch(/contre 1,0 °C ces 7 derniers jours : −30 % de chauffage attendu\./);
    // a week without heating has no percentage, and a change under 1 % is not one
    expect(text(aheadHtml(ahead({ kwh: 0, mean: 17 }), null, null))).toMatch(/contre 17,0 °C ces 7 derniers jours\. Chauffage seul/);
    expect(text(aheadHtml(ahead({ kwh: 209, mean: 4 }), null, null))).not.toMatch(/de chauffage attendu\b/);
  });
  it('sans prévision : la raison, en une ligne ; sans météo : rien de plus', () => {
    expect(text(aheadHtml('sans-prevision', 0.2, null))).toMatch(/prochaine collecte/);
    expect(text(aheadHtml('sans-signature', 0.2, null))).toMatch(/pas encore assez de jours de chauffe/);
    expect(aheadHtml('sans-meteo', 0.2, null)).toBe('');
  });
  it('la carte porte le bloc dans son pli', () => {
    const w = { from: '2026-11-02', to: '2026-11-08', beforeFrom: '2025-11-02', beforeTo: '2025-11-08', kwh: 60, eur: null, climate: 4, noClimate: null, unusual: [] } as WeekSummary;
    expect(weekHtml(w, '<p id="week-ahead">x</p>')).toMatch(/<p id="week-ahead">x<\/p>\s*<\/details>/);
    expect(weekHtml(w)).not.toMatch(/week-ahead/);
  });
});
