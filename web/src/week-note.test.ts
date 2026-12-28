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
    expect(weekNoteHtml(note, '2026-11-14')).not.toBe('');
    expect(weekNoteHtml(note, '2026-11-15')).toBe('');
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
