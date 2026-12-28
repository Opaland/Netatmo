// #793: « Le mot de la semaine », the card of the text written by the collector's agent.
import { describe, expect, it } from 'vitest';
import { weekNoteHtml, weekNoteOf } from './week-note';

const doc = { period: '2026-S45', from: '2026-11-02', to: '2026-11-08', markdown: 'Le chauffage a pris 60 kWh.', model: 'm', verified: true };

describe('weekNoteOf : la forme écrite par le collecteur, ou rien', () => {
  it('garde le texte bien formé', () => expect(weekNoteOf(doc)?.markdown).toBe(doc.markdown));
  it.each([null, undefined, 3, [], {}, { ...doc, markdown: '' }, { ...doc, markdown: 4 }, { ...doc, to: 'hier' }, { ...doc, from: undefined }])(
    'refuse %j',
    (bad) => expect(weekNoteOf(bad)).toBeNull(),
  );
});

describe('weekNoteHtml', () => {
  const note = weekNoteOf(doc)!;
  it('dit qui l’a écrit, pour quels jours, et que les chiffres font foi', () => {
    const out = weekNoteHtml(note, '2026-11-08');
    expect(out).toContain('rédigé par l&#39;IA');
    expect(out).toContain('du 2 au 8 nov.');
    expect(out).toContain('Les chiffres font foi');
    expect(out).toContain('Le chauffage a pris 60 kWh.');
  });
  it('n’est pas montré quand les données ont plus d’une semaine d’avance sur lui', () => {
    // #1124: still there the next Sunday (age 7), before the Monday night writes the next one
    expect(weekNoteHtml(note, '2026-11-15')).not.toBe('');
    expect(weekNoteHtml(note, '2026-11-16')).toBe('');
  });
  it('n’est pas montré avant la fin de sa semaine (données plus anciennes)', () => {
    expect(weekNoteHtml(note, '2026-11-07')).toBe('');
  });
  it('dit les nombres non vérifiés', () => {
    expect(weekNoteHtml({ ...note, verified: false }, '2026-11-08')).toContain('n’ont pas pu être vérifiés');
  });
  it('échappe le texte', () => {
    expect(weekNoteHtml({ ...note, markdown: '<img src=x onerror=1>' }, '2026-11-08')).not.toContain('<img');
  });
});

describe('weekNoteHtml : ce qui a été envoyé à l’IA (#1123)', () => {
  const sent = {
    ...doc,
    facts: { chauffage_kwh: 60 },
    tool_results: [{ outil: 'pieces_de_la_semaine', demande: {}, reponse: { pieces: [{ piece: 'Pièce A', kwh: 12 }] } }],
    pseudonyms: { 'Pièce A': 'Salon <1>' },
  };

  it('montre les faits et les réponses des outils, et la correspondance des pseudonymes', () => {
    const out = weekNoteHtml(weekNoteOf(sent)!, '2026-11-08');
    expect(out).toContain("Voir exactement ce qui a été envoyé à l'IA");
    expect(out).toContain('class="facts-json"');
    expect(out).toContain('chauffage_kwh');
    expect(out).toContain('pieces_de_la_semaine');
    expect(out).toContain('Pièce A = Salon &lt;1&gt;');
  });

  it('dit que les réponses des outils d’un texte plus ancien n’ont pas été gardées', () => {
    const out = weekNoteHtml(weekNoteOf({ ...doc, facts: { chauffage_kwh: 60 } })!, '2026-11-08');
    expect(out).toContain('chauffage_kwh');
    expect(out).toContain('n’ont pas été enregistrées');
  });
});
