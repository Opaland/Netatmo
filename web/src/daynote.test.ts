// #720: « Pourquoi ce jour-là ? » — the text of a day, read as the collector writes it
// (collector/daynote.py), and its card: tagged « rédigée par l'IA », « Les chiffres font foi », nothing
// without a text.
import { describe, expect, it } from 'vitest';
import { type DayNote, dayNoteOf } from './data';
import { AI_TAG, DAY_NOTE_TITLE, dayNoteHtml } from './daynote';

const NOTE: DayNote = {
  day: '2026-03-29',
  generated: '2026-11-08T04:40:00+00:00',
  model: 'claude-opus-5-5',
  markdown: 'Le chauffage a pris 19,1 kWh pour 22,9 attendus. Bureau : fenêtre ouverte 3,0 h.',
  verified: true,
  facts: { chauffage: { kwh: 19.1 }, pieces_les_plus_ecartees: [{ piece: 'Pièce F' }] },
  pseudonyms: { 'Pièce F': 'Bureau' },
  usage: { requests: 1, input_tokens: 950, output_tokens: 90, cost_usd: 0.0056, cost_eur: 0.0049 },
};

describe('le texte d’un jour (#720)', () => {
  it('lit le jour demandé, et rien d’autre', () => {
    const doc = { entries: { '2026-03-29': NOTE } };
    expect(dayNoteOf(doc, '2026-03-29')).toBe(NOTE);
    expect(dayNoteOf(doc, '2026-03-28')).toBeNull();
    expect(dayNoteOf(doc, 'constructor')).toBeNull(); // A9: Object.hasOwn, never `in`
    expect(dayNoteOf(doc, '__proto__')).toBeNull();
    expect(dayNoteOf({ entries: Object.create({ '2026-03-28': NOTE }) }, '2026-03-28')).toBeNull(); // inherited: not the doc's
    expect(dayNoteOf(null, '2026-03-29')).toBeNull();
    expect(dayNoteOf({}, '2026-03-29')).toBeNull();
    expect(dayNoteOf({ entries: { '2026-03-29': { ...NOTE, markdown: '  ' } } }, '2026-03-29')).toBeNull(); // no text, no card
    expect(dayNoteOf({ entries: { '2026-03-29': { ...NOTE, markdown: 4 as unknown as string } } }, '2026-03-29')).toBeNull();
  });
});

describe('la carte « Pourquoi ce jour-là ? » (#720)', () => {
  it('dit qu’elle est rédigée par l’IA et que les chiffres font foi', () => {
    for (const home of [false, true]) {
      const card = dayNoteHtml(NOTE, NOTE.day, home);
      expect(card).toContain(DAY_NOTE_TITLE);
      expect(card).toContain(`<span class="tag">${AI_TAG.replace("'", '&#39;')}</span>`);
      expect(card).toContain('Les chiffres font foi');
      expect(card).toContain('19,1 kWh pour 22,9 attendus');
      expect(card).not.toContain('n’ont pas pu être vérifiés');
    }
  });

  it('Accueil : la date et le lien vers le jour signalé ; le jour : ce qui a été envoyé et le coût', () => {
    const home = dayNoteHtml(NOTE, NOTE.day, true);
    expect(home).toContain('href="#historique-jours-2026-03-29"');
    expect(home).toContain('<h2');
    expect(home).not.toContain('envoyé à l');
    const inline = dayNoteHtml(NOTE, NOTE.day);
    expect(inline).toContain('<h3'); // under « Jours inhabituels »
    expect(inline).toContain('Voir exactement ce qui a été envoyé à l');
    expect(inline).toContain('Pièce F = Bureau');
    expect(inline).toContain('950');
  });

  it('dit quand des nombres n’ont pas pu être vérifiés', () => {
    expect(dayNoteHtml({ ...NOTE, verified: false }, NOTE.day)).toContain('n’ont pas pu être vérifiés');
  });

  it('échappe le texte qu’il ne rend pas en Markdown', () => {
    const card = dayNoteHtml({ ...NOTE, markdown: '<img src=x onerror=alert(1)> Fenêtre.', pseudonyms: { '<b>': '<i>' } }, NOTE.day);
    expect(card).not.toContain('<img');
    expect(card).not.toContain('<b> =');
  });
});
