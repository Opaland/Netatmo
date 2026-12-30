// #782 (L1): the card « Cette semaine » says the gap of an unusual day against the expected it shows,
// bounded to 0 (shownGap, analysis.ts), never against a fit that expects less than nothing.
import { describe, expect, it, vi } from 'vitest';
import type { ThreadDay, WeekForecast } from './forecast';
import type { WeekSummary } from './week';

// app.ts reads #app when it loads; the card's text needs no page (as lazy.test.ts)
vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, addEventListener: () => undefined, documentElement: { dataset: {} } });
const { aheadHtml, threadHtml, weekHtml } = await import('./views/week');
const { gainsItem } = await import('./views/gestes');

const week = (expected: number): WeekSummary => ({
  from: '2026-11-02',
  to: '2026-11-08',
  beforeFrom: '2025-11-02',
  beforeTo: '2025-11-08',
  kwh: 60,
  eur: null,
  climate: 4,
  noClimate: null,
  leftOut: new Map(),
  judged: 7,
  enough: true,
  heating: true,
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

describe('Cette semaine : l’année de la comparaison', () => {
  const vs = (w: WeekSummary) => /vs les mêmes jours de ([^,]+), à climat égal/.exec(weekHtml(w))?.[1];
  it('la semaine du nouvel an se compare à celle d’un an plus tôt, à cheval aussi, jamais à « 2026 » seul', () => {
    expect(vs({ ...week(1), from: '2026-12-29', to: '2027-01-04', beforeFrom: '2025-12-29', beforeTo: '2026-01-04' })).toBe('2025–2026');
    expect(vs(week(1))).toBe('2025');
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
    expect(t).toMatch(/Entre 180 kWh et 240 kWh, neuf fois sur dix\. 4,0 °C annoncés en moyenne dehors\./);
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
  it('« Aucun jour inhabituel » ne parle que des jours jugés', () => {
    const calm = { ...week(0), unusual: [] };
    const none = (w: Partial<WeekSummary>) => /week-unusual-none">(.*?)<\/p>/.exec(weekHtml({ ...calm, ...w }))![1];
    expect(none({})).toBe('Aucun jour inhabituel.');
    expect(none({ judged: 3 })).toBe('Aucun jour inhabituel parmi les 3 jours jugés sur 7 (les autres : doux, sans chauffage ou pas relevés en entier).');
    expect(none({ judged: 1 })).toMatch(/^Un seul jour jugé sur 7, il n’est pas inhabituel/);
    expect(none({ judged: 0 })).toMatch(/aucun jour à juger cette semaine/);
    expect(none({ heating: false, enough: false })).toMatch(/seul le chauffage est jugé/);
    expect(none({ enough: false })).toMatch(/pas encore assez de jours de chauffage/);
  });
  it('la carte porte le bloc dans son pli', () => {
    const w = { from: '2026-11-02', to: '2026-11-08', beforeFrom: '2025-11-02', beforeTo: '2025-11-08', kwh: 60, eur: null, climate: 4, noClimate: null, unusual: [], leftOut: new Map(), judged: 7, enough: true, heating: true } as WeekSummary;
    expect(weekHtml(w, '<p id="week-ahead">x</p>')).toMatch(/<p id="week-ahead">x<\/p>\s*<\/details>/);
    expect(weekHtml(w)).not.toMatch(/week-ahead/);
  });
  it('#782 : les pièces hors de la comparaison sont nommées, seulement s’il y a une comparaison', () => {
    const w = { ...week(2), leftOut: new Map([['r-b', '2026-02-01']]) };
    const name = (id: string) => (id === 'r-b' ? 'Bureau' : id);
    expect(text(weekHtml(w, '', name))).toMatch(/Comparaison hors Bureau \(ajouté le 1er févr\. 2026\)\./);
    expect(weekHtml({ ...w, climate: null, noClimate: 'trop-doux' }, '', name)).not.toMatch(/week-left-out/);
    expect(weekHtml(week(2), '', name)).not.toMatch(/week-left-out/);
  });
});

describe('Le fil des jours de l’Accueil (#884)', () => {
  const days: ThreadDay[] = [
    { day: '2026-11-07', kwh: 10, mean: 8.4, ahead: false },
    { day: '2026-11-08', kwh: null, mean: null, ahead: false },
    { day: '2026-11-09', kwh: 20, mean: 4.6, ahead: true },
    { day: '2026-11-10', kwh: 5, mean: -0.6, ahead: true },
  ];
  const f = { ...ahead(null), from: '2026-11-09', to: '2026-11-10', kwh: 25 };
  const bars = (h: string) => [...h.matchAll(/<span class="([^"]*)" style="height:(\d+)%" title="([^"]*)">/g)].map((m) => [m[1].trim(), Number(m[2]), m[3].replace(/\s/g, ' ')]);

  it('une barre par jour à l’échelle du plus grand, hachurée si attendue, grise si non relevée', () => {
    const b = bars(threadHtml(days, f, 0.2));
    expect(b.map((x) => [x[0], x[1]])).toEqual([['', 50], ['none', 0], ['next', 100], ['next', 25]]);
    expect(b[0][2]).toMatch(/7 novembre 2026 : 10 kWh, 8,4 °C dehors$/);
    expect(b[1][2]).toMatch(/8 novembre 2026 : chauffage non relevé$/);
    expect(b[2][2]).toMatch(/9 novembre 2026 : ≈ 20 kWh, 4,6 °C dehors annoncés$/);
  });

  it('dit le mesuré sans compter le jour non relevé, l’attendu et son coût, et la température sous chaque jour', () => {
    const t = text(threadHtml(days, f, 0.2));
    expect(t).toMatch(/10 kWh mesurés du 7 au 8 nov\., 1 jour sur 2/);
    expect(t).toMatch(/≈ 25 kWh attendus du 9 au 10 nov\., ≈ 5 €/);
    expect(threadHtml(days, f, 0.2)).toMatch(/<span>8<\/span><span>–<\/span><span>5<\/span><span>-1<\/span>/);
    // −0,4 °C rounds to 0, never « -0 »
    expect(threadHtml([{ day: '2026-11-08', kwh: 3, mean: -0.4, ahead: false }], 'sans-prevision', null)).toMatch(/<span>0<\/span>/);
    expect(text(threadHtml(days, f, null))).not.toMatch(/€/);
    expect(threadHtml(days, f, 0.2).replace(/\s/g, ' ')).toMatch(/aria-label="Chauffage par jour : 10 kWh mesurés du 7 au 8 nov\., ≈ 25 kWh attendus du 9 au 10 nov\."/);
  });

  it('sans prévision : les jours mesurés seuls, la raison dite, ni trait ni « attendu »', () => {
    const h = threadHtml(days.slice(0, 2), 'sans-prevision', 0.2);
    expect(bars(h)).toHaveLength(2);
    expect(h).not.toMatch(/has-next|attendu/);
    expect(text(h)).toMatch(/Jours à venir : /);
  });
});

describe('Le plus grand gain dans « À faire » (D166)', () => {
  const g = (id: 'offre' | 'consigne', eur: number, title: string) => ({ id, eur, title, detail: '', caution: '', href: '#x', link: '' });
  it('le plus grand gain, en euros par an, et combien de pistes ; rien sans gain', () => {
    const one = gainsItem([g('consigne', 108.4, 'Demander 1 °C de moins aux radiateurs')])!;
    expect(one.title.replace(/\s/g, ' ')).toBe('Gagner ≈ 108 € par an');
    expect(one.sub).toBe('Demander 1 °C de moins aux radiateurs.');
    const two = gainsItem([g('consigne', 108.4, 'Demander 1 °C de moins aux radiateurs'), g('offre', 92, 'Passer à l’offre Tempo')])!;
    expect(two.sub).toBe('Demander 1 °C de moins aux radiateurs, et 1 autre piste.');
    expect(two.href).toBe('#outils-economies');
    expect(gainsItem([])).toBeNull();
  });
});

describe('un écart d’une semaine dans le bruit n’est ni un gain ni une hausse (#1051, D188)', () => {
  const w = { from: '2026-11-02', to: '2026-11-08', beforeFrom: '2025-11-02', beforeTo: '2025-11-08', kwh: 60, eur: null, noClimate: null, unusual: [], leftOut: new Map(), judged: 7, enough: true, heating: true };
  const delta = (climate: number) => /class="delta (\w+)"/.exec(weekHtml({ ...w, climate } as WeekSummary))![1];
  it('sous le seuil : écrit, sans couleur ; au-delà : hausse ou baisse', () => {
    expect([-24, 24].map(delta)).toEqual(['neutral', 'neutral']);
    expect([-26, 26].map(delta)).toEqual(['down', 'up']);
    expect(weekHtml({ ...w, climate: -24 } as WeekSummary)).toMatch(/−24/);
    expect(weekHtml({ ...w, climate: -24 } as WeekSummary)).toMatch(/un écart de moins de 25\u00a0% arrive souvent sans que rien n’ait changé/);
  });
});
