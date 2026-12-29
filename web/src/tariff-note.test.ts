// #794: « Votre nouveau tarif », the card of what the collector computed and the AI explained.
import { describe, expect, it } from 'vitest';
import { tariffNoteHtml, tariffNoteOf } from './tariff-note';

const doc = {
  period: '2027-04-01-abc',
  day: '2027-04-01',
  markdown: 'Le lave-linge <b>Prise</b> coûterait environ 14 €.',
  model: 'm',
  verified: true,
  pseudonyms: { 'prise 3': 'Machine <i>', 'prise 9': 'Four' },
  facts: {
    avant: { cout_total_eur: 2255, dont_abonnement_eur: 287, part_heures_creuses_pct: 36 },
    apres: { cout_total_eur: 2269, dont_abonnement_eur: 287, part_heures_creuses_pct: 34 },
    jours_comptes: 365,
    perimetre: 'tout le logement',
    ecart_eur: 14,
    appareils_a_lancer_en_heures_creuses: [{ appareil: 'prise 3', type: 'lave-linge' }],
  },
};
const facts = (patch: object) => tariffNoteOf({ ...doc, facts: { ...doc.facts, ...patch } })!;

describe('tariffNoteOf : la forme écrite par la collecte, ou rien', () => {
  it('garde le texte bien formé', () => expect(tariffNoteOf(doc)?.day).toBe('2027-04-01'));
  it.each([null, 3, [], {}, { ...doc, markdown: ' ' }, { ...doc, day: 'demain' }, { ...doc, facts: undefined }, { ...doc, facts: { ...doc.facts, avant: {} } }, { ...doc, facts: { ...doc.facts, ecart_eur: '14' } }])(
    'refuse %j',
    (bad) => expect(tariffNoteOf(bad)).toBeNull(),
  );
});

describe('tariffNoteHtml', () => {
  it('dit l’écart, le jour, avant et après, et qui a écrit le texte', () => {
    const out = tariffNoteHtml(tariffNoteOf(doc)!, '2026-11-08');
    expect(out).toContain('14\u00a0€ de plus');
    expect(out).toContain('1er avril 2027');
    expect(out).toContain('36\u00a0%');
    expect(out).toContain('34\u00a0%');
    expect(out).toContain('rédigée par l&#39;IA');
    expect(out).toContain('Les chiffres font foi');
  });
  it('une économie, un coût égal', () => {
    expect(tariffNoteHtml(facts({ ecart_eur: -20 }), '2026-11-08')).toContain('20\u00a0€ de moins');
    expect(tariffNoteHtml(facts({ ecart_eur: 0 }), '2026-11-08')).toContain('Même coût');
  });
  it('échappe le texte et les noms, et ne nomme que les prises citées', () => {
    const out = tariffNoteHtml(tariffNoteOf(doc)!, '2026-11-08');
    expect(out).not.toMatch(/<b>Prise|<i>/);
    expect(out).toContain('prise 3 = Machine &lt;i&gt;');
    expect(out).not.toContain('Four');
  });
  it('dit quand un nombre n’a pas été vérifié', () => {
    expect(tariffNoteHtml({ ...tariffNoteOf(doc)!, verified: false }, '2026-11-08')).toContain('n’ont pas pu être vérifiés');
  });
  it('disparaît six mois après le changement', () => {
    expect(tariffNoteHtml(tariffNoteOf(doc)!, '2027-09-28')).not.toBe('');
    expect(tariffNoteHtml(tariffNoteOf(doc)!, '2027-09-29')).toBe('');
  });
});
