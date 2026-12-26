// #721: « Électroménager commenté » — the note read as the collector writes it (collector/appliances.py),
// and its card: tagged « rédigée par l'IA », « Les chiffres font foi », the computed figures under their
// real names, the drift said, nothing without a text.
import { describe, expect, it } from 'vitest';
import { APPLIANCE_NOTE_TITLE, applianceLines, applianceNoteHtml, monthLabel, runDayText } from './appliance-note';
import { type ApplianceNote, applianceNoteOf } from './data';

// The shape of tests/test_electromenager.py's home (made-up values).
const FACTS = {
  mois: 'novembre 2026',
  jours_du_mois: 30,
  jour_de_fonctionnement: 'un jour où la prise a mesuré au moins 0,1 kWh ; il peut compter plusieurs cycles',
  appareils_a_cycles: [
    {
      appareil: 'prise 1',
      type: 'lave-linge',
      jours_mesures: 25,
      kwh_mois: 16.5,
      jours_de_fonctionnement: 10,
      kwh_jours_de_fonctionnement: 15,
      kwh_par_jour_de_fonctionnement: 1.5,
      cout_estime_eur: 2.91,
      cout_par_jour_de_fonctionnement_eur: 0.29,
      economie_si_tout_en_heures_creuses_eur: 0.55,
    },
    { appareil: 'prise 2', type: 'sèche-linge', jours_mesures: 5, kwh_mois: 12, jours_de_fonctionnement: 1, kwh_par_jour_de_fonctionnement: 2.4 },
  ],
  seuil_derive_pct: 15,
  jours_recents: 30,
  jours_de_reference: 90,
  ecart_de_temperature_admis: 2,
  froid: [
    {
      appareil: 'prise 3',
      type: 'réfrigérateur ou congélateur',
      kwh_par_jour_30_derniers_jours: 1.2,
      kwh_par_jour_90_jours_precedents: 1,
      jours_mesures_30_derniers_jours: 30,
      jours_mesures_90_jours_precedents: 82,
      evolution_pct: 20,
      derive_au_dela_du_seuil: true,
    },
    { appareil: 'prise 4', kwh_par_jour_30_derniers_jours: 0.8, kwh_par_jour_90_jours_precedents: 0.6, evolution_pct: 33, derive_au_dela_du_seuil: false },
    { appareil: 'prise 5', kwh_par_jour_30_derniers_jours: 0.5, jours_mesures_30_derniers_jours: 24, evolution_pct: -3, derive_au_dela_du_seuil: false },
    { appareil: 'prise 6', kwh_par_jour_30_derniers_jours: 0.9, tendance: 'non jugée : trop peu de jours mesurés' },
  ],
};
const NOTE: ApplianceNote = {
  period: '2026-11',
  generated: '2026-12-01T04:40:00+00:00',
  model: 'claude-opus-5-5',
  markdown: 'Le Lave-linge de Zoé a tourné 10 jours, environ 2,91 €.',
  verified: true,
  facts: FACTS,
  pseudonyms: { 'prise 1': 'Lave-linge de Zoé', 'prise 3': 'Frigo du cellier', 'prise 9': 'Box TV', 'Pièce A': 'Salon' },
  usage: { requests: 1, input_tokens: 900, output_tokens: 120, cost_usd: 0.006, cost_eur: 0.0052 },
};

describe('le commentaire de l’électroménager, tel que le collecteur l’écrit (#721)', () => {
  it('se lit seulement avec un texte et son mois', () => {
    expect(applianceNoteOf(NOTE)).toBe(NOTE);
    expect(applianceNoteOf(null)).toBeNull();
    expect(applianceNoteOf({})).toBeNull();
    expect(applianceNoteOf({ ...NOTE, markdown: '  ' })).toBeNull();
    expect(applianceNoteOf({ ...NOTE, period: 4 })).toBeNull();
    expect(applianceNoteOf('texte')).toBeNull();
  });

  it('dit le mois en toutes lettres', () => {
    expect(monthLabel('2026-11')).toBe('novembre 2026');
    expect(monthLabel('2026-13')).toBe('2026-13');
  });
});

describe('les chiffres calculés (#721)', () => {
  const lines = applianceLines(FACTS, NOTE.pseudonyms);

  it('nomment l’appareil par son vrai nom, sinon par son pseudonyme', () => {
    expect(lines.map((l) => l.text.split(' : ')[0])).toEqual(['Lave-linge de Zoé', 'prise 2', 'Frigo du cellier', 'prise 4', 'prise 5', 'prise 6']);
  });

  it('disent les jours de fonctionnement, les kWh, le coût et l’économie en heures creuses', () => {
    expect(lines[0].text).toBe(
      'Lave-linge de Zoé : 10 jours de fonctionnement, 25 jours mesurés sur 30, 1,5 kWh par jour de fonctionnement, environ 2,91 € au contrat, 0,55 € de moins si tout passait en heures creuses',
    );
    expect(lines[1].text).toBe('prise 2 : 1 jour de fonctionnement, 5 jours mesurés sur 30, 2,4 kWh par jour de fonctionnement'); // no contract: no €
  });

  it('disent la dérive du froid, et la distinguent d’une hausse par temps chaud', () => {
    expect(lines[2]).toEqual({
      text: 'Frigo du cellier : 1,2 kWh par jour sur les 30 derniers jours, 1 kWh par jour sur 82 jours mesurés des 90 d’avant (+20 %) : dérive au-delà de +15 %, avec au plus 2 °C de plus dehors',
      drift: true,
    });
    expect(lines[3].text).toMatch(/\(\+33 %\) : hausse avec plus de 2 °C de plus dehors, pas comptée comme une dérive$/);
    expect(lines[4].text).toMatch(/\(−3 %\) : sous le seuil de dérive \(\+15 %\)$/);
    expect(lines[4].text).toMatch(/^prise 5 : 0,5 kWh par jour sur 24 jours mesurés des 30 derniers \(/);
    expect(lines[5].text).toMatch(/: tendance non jugée : trop peu de jours mesurés$/);
    expect(lines.filter((l) => l.drift)).toHaveLength(1);
  });

  it('disent les fenêtres et l’écart admis tels que les faits les portent, une seule source (#817 B3)', () => {
    const f = { ...FACTS, jours_recents: 28, jours_de_reference: 120, ecart_de_temperature_admis: 1.5 };
    const [, , cold, warm] = applianceLines(f, NOTE.pseudonyms);
    expect(cold.text).toContain('1,2 kWh par jour sur les 28 derniers jours,');
    expect(cold.text).toContain('sur 82 jours mesurés des 120 d’avant');
    expect(cold.text).toMatch(/avec au plus 1,5 °C de plus dehors$/);
    expect(warm.text).toContain('hausse avec plus de 1,5 °C de plus dehors');
    // without them (a note written before #817): the windows of the keys' names, the margin unsaid
    const old = applianceLines({ ...FACTS, jours_recents: undefined, jours_de_reference: undefined, ecart_de_temperature_admis: undefined });
    expect(old[2].text).toMatch(/sur les 30 derniers jours, 1 kWh par jour sur 82 jours mesurés des 90 d’avant .* à climat comparable$/);
    expect(old[3].text).toMatch(/hausse par temps plus chaud dehors, pas comptée comme une dérive$/);
  });

  it('laissent de côté ce que le collecteur n’écrit pas', () => {
    expect(applianceLines(null)).toEqual([]);
    expect(applianceLines({ appareils_a_cycles: 'x', froid: [null, 3, { appareil: 'prise 1' }] })).toEqual([]);
    expect(applianceLines(FACTS, { constructor: 'x' } as unknown as Record<string, string>)[0].text).toMatch(/^prise 1 :/); // A9: own keys only
  });
});

describe('la carte « Électroménager commenté » (#721)', () => {
  const card = applianceNoteHtml(NOTE);

  it('dit qu’elle est rédigée par l’IA, ce qu’est un jour de fonctionnement et que les chiffres font foi', () => {
    expect(card).toContain(APPLIANCE_NOTE_TITLE);
    expect(card).toContain('rédigée par l&#39;IA');
    expect(card).toContain('novembre 2026');
    expect(card).toContain('Les chiffres font foi');
    expect(card).toContain(runDayText(FACTS).replace(/’/g, '’'));
    expect(runDayText(FACTS)).toContain('au moins 0,1 kWh');
    expect(card).toContain('<li class="appl-note-drift"><strong>Frigo du cellier');
    expect(card).not.toContain('Attention');
  });

  it('montre ce qui a été envoyé, et la correspondance des prises seulement', () => {
    expect(card).toContain('Voir exactement ce qui a été envoyé');
    expect(card).toContain('<li>prise 1 = Lave-linge de Zoé</li>');
    expect(card).not.toContain('Pièce A = Salon');
    expect(card).not.toContain('prise 9 = Box TV'); // #817 B3: a plug absent from the facts was not sent
  });

  it('prévient quand un nombre n’a pas pu être vérifié, et échappe le texte', () => {
    expect(applianceNoteHtml({ ...NOTE, verified: false })).toContain('n’ont pas pu être vérifiés');
    const evil = applianceNoteHtml({ ...NOTE, pseudonyms: { 'prise 1': '<img src=x onerror=alert(1)>' } });
    expect(evil).not.toContain('<img');
  });
});
