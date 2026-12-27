// #722: the review of a season or a year, read as the collector writes it (collector/review.py), and its
// card: tagged « rédigée par l'IA », « Les chiffres font foi », the computed figures and the three ways
// to save under the rooms' real names, in their rank, their hypothesis said; nothing without a text.
import { describe, expect, it } from 'vitest';
import { type ReviewNotes, reviewNoteOf } from './data';
import { oldRuleText, reviewBounds, reviewFigures, reviewNoteHtml, reviewPeriodsFor, reviewTitle, tracksTitle, withNames } from './review-note';

// The shape of tests/test_bilan.py's home (made-up values).
const HYPOTHESIS = 'règle simple : environ 7 % de chauffage en moins par degré de consigne en moins, sur la consommation de la pièce pendant la période ; non mesurée sur ce logement ; euros au prix moyen du kWh de la période, abonnement exclu';
const FACTS = {
  bilan: 'saison de chauffe 2025-2026',
  periode: 'du 1er octobre 2025 au 30 avril 2026',
  periode_precedente: 'du 1er octobre 2024 au 30 avril 2025',
  total_kwh: 4710.5,
  chauffage_kwh: 3392,
  comparaison: {
    total_kwh: 3392,
    total_kwh_periode_precedente: 3392,
    evolution_pct: 0,
    dju: 2544,
    dju_periode_precedente: 2756,
    chauffage_kwh_par_dju: 1.33,
    chauffage_kwh_par_dju_periode_precedente: 1.23,
    evolution_a_climat_egal_pct: 8,
    pieces_hors_comparaison: ['Pièce C', 'Pièce D'],
  },
  pieces: [{ piece: 'Pièce A', usage: 'chauffage', kwh: 1908, consigne_moyenne_c: 20.5 }],
  cout_energie_estime_eur: 905,
  pistes: [
    { piste: '1 °C de moins sur la consigne de Pièce A', consigne_moyenne_c: 20.5, consigne_proposee_c: 19.5, kwh_economises: 134, eur_economises: 26, rang: 1, hypothese: HYPOTHESIS },
    { piste: '1 °C de moins sur la consigne de Pièce B', consigne_moyenne_c: 19, consigne_proposee_c: 18, kwh_economises: 89, eur_economises: 17, rang: 2, hypothese: HYPOTHESIS },
    { piste: '1 °C de moins sur la consigne de Pièce C', kwh_economises: 35, eur_economises: 7, rang: 3, hypothese: HYPOTHESIS },
  ],
};
const NAMES = { 'Pièce A': 'Salon de Zoé', 'Pièce B': 'Chambre', 'Pièce C': 'Bureau', 'Pièce D': 'Chauffe-eau', 'Pièce AA': 'Grenier' };
const NOTE = {
  period: 'saison-2025-2026',
  generated: '2026-05-02T04:45:00+00:00',
  model: 'claude-opus-5-5',
  markdown: '### En bref\nLe logement a consommé 4710,5 kWh.',
  verified: true,
  facts: FACTS,
  pseudonyms: NAMES,
  usage: { requests: 1, input_tokens: 2600, output_tokens: 520, cost_usd: 0.0208, cost_eur: 0.0181 },
};

describe('le bilan lu tel que le collecteur l’écrit', () => {
  it('une entrée par période, gardée par hasOwn (A9)', () => {
    const doc = { entries: { 'saison-2025-2026': NOTE } } as unknown as ReviewNotes;
    expect(reviewNoteOf(doc, 'saison-2025-2026')?.markdown).toContain('4710,5');
    expect(reviewNoteOf(doc, 'annee-2025')).toBeNull();
    expect(reviewNoteOf({ entries: {} } as ReviewNotes, 'constructor')).toBeNull();
    expect(reviewNoteOf({ entries: { 'annee-2025': { ...NOTE, period: 'annee-2025', markdown: '  ' } } } as unknown as ReviewNotes, 'annee-2025')).toBeNull();
    // an entry filed under another period is not taken for this one
    expect(reviewNoteOf({ entries: { 'annee-2025': NOTE } } as unknown as ReviewNotes, 'annee-2025')).toBeNull();
    expect(reviewNoteOf(null, 'annee-2025')).toBeNull();
  });

  it('#1024: les jours sans relevé sortis de la comparaison sont dits', () => {
    const with_ = (n?: number) => reviewFigures({ ...FACTS, comparaison: { ...FACTS.comparaison, jours_hors_comparaison: n } }, NAMES).figures;
    expect(with_(9)).toContain('9 jours sans relevé, hors comparaison');
    expect(with_(1)).toContain('1 jour sans relevé, hors comparaison');
    expect(with_().join(' ')).not.toMatch(/sans relevé/);
  });

  it('#1030: un radiateur arrêté exprès est dit par son nom, avec sa date', () => {
    const stopped = [{ piece: 'Pièce A', depuis: 'le 14 octobre 2025' }];
    const { figures } = reviewFigures({ ...FACTS, comparaison: { ...FACTS.comparaison, radiateurs_arretes_volontairement: stopped } }, NAMES);
    expect(figures).toContain('Salon de Zoé : radiateur arrêté volontairement depuis le 14 octobre 2025');
    expect(reviewFigures(FACTS, NAMES).figures.join(' ')).not.toContain('arrêté');
  });

  it('#1031: un bilan écrit avant la règle des jours perdus le dit, et lui seul', () => {
    const cmp = (more: object) => ({ ...FACTS, comparaison: { evolution_pct: -4, ...more } });
    expect(oldRuleText(cmp({}), true)).toContain('Rapport, qui fait foi');
    expect(oldRuleText(cmp({}), false)).toBe(''); // no day lost: the figure is the same
    expect(oldRuleText(cmp({ jours_hors_comparaison: 9 }), true)).toBe(''); // written with the rule
    expect(oldRuleText({ ...FACTS, comparaison: undefined }, true)).toBe(''); // nothing compared
    expect(reviewNoteHtml({ ...NOTE, facts: cmp({}) }, true)).toContain('review-old-rule');
    expect(reviewNoteHtml({ ...NOTE, facts: cmp({}) })).not.toContain('review-old-rule');
  });

  it('les bornes d’une période sont celles du collecteur (review.bounds)', () => {
    expect(reviewBounds('saison-2025-2026')).toEqual(['2025-10-01', '2026-04-30']);
    expect(reviewBounds('annee-2025')).toEqual(['2025-01-01', '2025-12-31']);
    expect(reviewBounds('autre')).toBeNull();
  });

  it('le rapport d’une année montre la saison qui s’y termine, puis l’année', () => {
    expect(reviewPeriodsFor(2026)).toEqual(['saison-2025-2026', 'annee-2026']);
    expect(reviewTitle('saison-2025-2026')).toBe('Bilan de l’hiver 2025-2026, d’octobre à avril');
    expect(reviewTitle('annee-2025')).toBe('Bilan de l’année 2025');
  });
});

describe('les chiffres calculés et les trois pistes', () => {
  it('les noms en place des pseudonymes, mot entier', () => {
    expect(withNames('Pièce A et Pièce AA', NAMES)).toBe('Salon de Zoé et Grenier');
    expect(withNames('Pièce AB', NAMES)).toBe('Pièce AB');
  });

  it('total, coût, à climat égal et les pièces hors comparaison, sous leur nom', () => {
    const { figures } = reviewFigures(FACTS, NAMES);
    expect(figures).toEqual([
      'Consommation : 4\u202f711\u00a0kWh, environ 905\u00a0€ d’énergie (abonnement exclu)',
      'À climat égal : +8 % par degré-jour (1,33\u00a0kWh contre 1,23)',
      'Hors comparaison, non mesurés sur les deux périodes : Bureau, Chauffe-eau',
    ]);
    expect(reviewFigures({ ...FACTS, comparaison: { ...FACTS.comparaison, evolution_a_climat_egal_pct: -15 } }).figures[1]).toMatch(/^À climat égal : −15 %/);
  });

  it('sans climat égal (hiver trop doux), l’évolution brute est dite comme telle', () => {
    const cmp = { ...FACTS.comparaison, evolution_a_climat_egal_pct: undefined, evolution_pct: 12 };
    expect(reviewFigures({ ...FACTS, comparaison: cmp }).figures[1]).toBe('Évolution : +12 % (pas de comparaison à climat égal : hiver trop doux ou pas de chauffage avant)');
  });

  it('les pistes dans leur rang, kWh et euros, l’hypothèse dite une fois', () => {
    const { tracks, hypothesis } = reviewFigures(FACTS, NAMES);
    expect(tracks).toEqual([
      '1 °C de moins sur la consigne de Salon de Zoé (de 20,5 à 19,5 °C en moyenne) : environ 26\u00a0€ (134\u00a0kWh)',
      '1 °C de moins sur la consigne de Chambre (de 19 à 18 °C en moyenne) : environ 17\u00a0€ (89\u00a0kWh)',
      '1 °C de moins sur la consigne de Bureau : environ 7\u00a0€ (35\u00a0kWh)',
    ]);
    expect(hypothesis).toBe(`Hypothèse : ${HYPOTHESIS}.`);
    // without a contract: kWh only
    const kwh = reviewFigures({ ...FACTS, pistes: [{ piste: 'x', kwh_economises: 12, hypothese: 'h' }] });
    expect(kwh.tracks).toEqual(['x : environ 12\u00a0kWh']);
  });

  it('une forme que le collecteur n’écrit pas : rien, sans exception', () => {
    for (const bad of [null, 3, 'texte', [], { pistes: 'non', comparaison: [] }, { pistes: [null, { piste: 'x' }] }]) {
      const r = reviewFigures(bad);
      expect(r.figures).toEqual([]);
      expect(r.tracks).toEqual([]);
    }
  });
});

describe('l’intertitre des pistes dit leur nombre et leur unité (#828)', () => {
  it('trois pistes en euros, deux en kWh seulement, une seule, aucune', () => {
    expect(tracksTitle(3, true)).toBe('Trois pistes, classées par euros économisés');
    expect(tracksTitle(2, false)).toBe('Deux pistes, classées par kWh économisés');
    expect(tracksTitle(1, true)).toBe('Une piste, en euros économisés');
    expect(tracksTitle(0, true)).toBe('');
  });

  it('deux pistes sans contrat : la carte ne promet ni trois pistes ni des euros', () => {
    const facts = { pistes: [{ piste: 'Pièce A', kwh_economises: 120 }, { piste: 'Pièce B', kwh_economises: 60 }] };
    const card = reviewNoteHtml({ ...NOTE, facts } as never);
    expect(card).toContain('<h4 class="review-sub">Deux pistes, classées par kWh économisés</h4>');
    expect(card).not.toContain('Trois pistes');
    expect(card).not.toContain('euros économisés');
  });
});

describe('la carte', () => {
  const card = reviewNoteHtml(NOTE as never);
  it('étiquetée, « Les chiffres font foi », chiffres et pistes, ce qui a été envoyé', () => {
    expect(card).toContain('Bilan de l’hiver 2025-2026, d’octobre à avril');
    expect(card).toContain('rédigée par l&#39;IA');
    expect(card).toContain('Les chiffres font foi');
    expect(card).toContain('Trois pistes, classées par euros économisés');
    expect(card).toContain('<ol class="review-tracks"><li>1 °C de moins sur la consigne de Salon de Zoé');
    expect(card).toContain('Une estimation, pas une mesure.');
    expect(card).toContain('Voir exactement ce qui a été envoyé à l');
    expect(card).toContain('Pièce A = Salon de Zoé');
    expect(card).not.toContain('Attention : certains nombres');
    expect(card).toMatch(/id="review-saison-2025-2026"/);
  });

  it('un texte non vérifié le dit', () => {
    expect(reviewNoteHtml({ ...NOTE, verified: false } as never)).toContain('Attention : certains nombres du texte n’ont pas pu être vérifiés.');
  });
});
