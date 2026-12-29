// #794: « Votre nouveau tarif », the card of what the collector computed and the AI explained.
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import { EXPLAINED_DAYS, PRICED_MIN_DAYS, explainHtml, tariffNoteHtml, tariffNoteOf } from './tariff-note';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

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
    expect(out.match(/Vos 12 derniers mois d’avant le changement/g)).toHaveLength(2); // #1214: caption and note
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

describe('faire expliquer un changement de plages', () => {
  const LAST = '2026-12-20';
  const daysTo = (end: string, n: number) => Array.from({ length: n }, (_, i) => addDays(end, -i));
  const READ = daysTo('2027-03-31', 800);
  const dated = [{ from: 600, to: 1080, since: '2027-01-15' }];

  it('sans plage datée, ou sans contrat partagé : dit quoi faire d’abord, sans bouton', () => {
    expect(explainHtml([], LAST, READ, true, null)).toBe('');
    expect(explainHtml([{ from: 600, to: 1080 }], LAST, READ, true, null)).toMatch(/à compter du/);
    const first = explainHtml(dated, LAST, READ, false, null);
    expect(first).toContain('partagez d’abord votre contrat');
    expect(first).not.toContain('hc-explain');
  });

  it('prêt : le bouton, et ce que l’effacement ne retire pas ; sans jeton il est inactif', () => {
    const ready = explainHtml(dated, LAST, READ, true, null);
    expect(ready).toContain('id="hc-explain">');
    expect(ready).toMatch(/ne retire pas cette copie/);
    const off = explainHtml(dated, LAST, READ, true, 'Connectez un jeton');
    expect(off).toContain('id="hc-explain" disabled');
    expect(off).toContain('Connectez un jeton');
  });

  it('#1218 : un changement trop ancien pour la collecte : une phrase, pas de bouton', () => {
    expect(explainHtml(dated, '2027-03-16', READ, true, null)).toContain('id="hc-explain"'); // 60 days
    for (const shared of [true, false]) {
      const old = explainHtml(dated, '2027-03-17', READ, shared, null);
      expect(old).toContain('Ce changement a plus de 60 jours');
      expect(old).not.toMatch(/hc-explain|partagez/);
    }
    // an old change and one to come: the second is explained
    expect(explainHtml([...dated, { from: 60, to: 360, since: '2027-06-01' }], '2027-03-17', READ, true, null)).toContain('id="hc-explain"');
  });

  it('moins de 300 jours relevés dans l’année d’avant : une phrase, pas de bouton', () => {
    // to come: the year up to the last day of data; a day read in several rooms counts once
    const read = daysTo(LAST, 299);
    for (const shared of [true, false]) {
      const few = explainHtml(dated, LAST, [...read, ...read], shared, null);
      expect(few).toMatch(/au moins 300 jours relevés.* en ont 299 pour l’instant\./);
      expect(few).not.toMatch(/hc-explain|partagez/);
    }
    expect(explainHtml(dated, LAST, daysTo(LAST, 300), true, null)).toContain('id="hc-explain"');
    // in force: the days after it do not count, nor those older than a year
    expect(explainHtml(dated, '2027-02-13', daysTo('2027-02-13', 329), true, null)).toMatch(/en ont 299\./);
    expect(explainHtml(dated, '2027-02-13', daysTo('2027-02-13', 330), true, null)).toContain('id="hc-explain"');
    expect(explainHtml(dated, LAST, daysTo(addDays(LAST, -66), 800), true, null)).toMatch(/en ont 299 /);
  });

  it('#1218 : la limite est celle de la collecte', () => {
    const py = readFileSync(new URL('../../collector/tariff.py', import.meta.url), 'utf8');
    expect(Number(/^RECENT_DAYS = (\d+)/m.exec(py)?.[1])).toBe(EXPLAINED_DAYS);
    expect(Number(/^MIN_DAYS = (\d+)/m.exec(py)?.[1])).toBe(PRICED_MIN_DAYS);
  });
});
