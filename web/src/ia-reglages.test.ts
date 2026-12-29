// #792: the proposed changes of the schedule, read as the collector writes them, and their card.
import { describe, expect, it } from 'vitest';
import { monthBefore, reglagesHtml, reglagesOf } from './ia-reglages';

const line = { room: 'r1', name: 'Salon <1>', when: 'la nuit, de 22 h à 7 h', from_c: 20, to_c: 19, kwh: 8, eur: 2, markdown: 'Le salon reste à 20 °C.' };
const DOC = {
  period: '2026-11',
  month: 'novembre 2026',
  model: 'claude-opus-5-5',
  verified: true,
  proposals: [line, { ...line, room: 'r2', name: 'Chambre', eur: undefined }],
  facts: { pistes: [{ piece: 'Pièce A' }] },
  pseudonyms: { 'Pièce A': 'Salon <1>', 'prise 1': 'Lave-linge' },
};
const LAST = '2026-12-28';

describe('reglagesOf : la forme écrite par le collecteur, ou rien', () => {
  it('garde les lignes bien formées, écarte les autres', () => {
    const bad = [null, 'x', { ...line, name: '' }, { ...line, kwh: '8' }, { ...line, to_c: NaN }, { ...line, markdown: ' ' }, { ...line, eur: 'x' }];
    expect(reglagesOf({ ...DOC, proposals: [...bad, line] })?.proposals).toEqual([line]);
  });
  it.each([null, 3, [], {}, { ...DOC, proposals: [] }, { ...DOC, proposals: 'x' }, { ...DOC, period: 4 }, { ...DOC, model: undefined }])('refuse %j', (bad) => expect(reglagesOf(bad)).toBeNull());
});

describe('monthBefore : le mois avant le dernier jour, même en cours', () => {
  it.each([
    ['2026-12-28', '2026-11'],
    ['2026-12-31', '2026-11'],
    ['2027-01-01', '2026-12'],
  ])('%s → %s', (day, month) => expect(monthBefore(day)).toBe(month));
});

describe('reglagesHtml', () => {
  const doc = reglagesOf(DOC)!;
  const out = reglagesHtml(doc, LAST);

  it('dit la pièce, la consigne, le moment et le gain calculé, avec ou sans euros', () => {
    expect(out).toContain('Salon &lt;1&gt; : 20,0 → 19,0 °C');
    expect(out).toContain('la nuit, de 22 h à 7 h · ≈ 2 €, 8 kWh sur le mois');
    expect(out).toContain('· ≈ 8 kWh sur le mois');
  });

  it('dit qui écrit, que rien n’est changé, que l’occupation n’est pas connue', () => {
    for (const s of ['rédigés par l&#39;IA', 'Rien n’est changé à votre place', 'ne sait pas si une pièce est occupée', 'Les chiffres font foi']) expect(out).toContain(s);
  });

  it('montre ce qui est parti, sans les prises, qui ne partent pas', () => {
    expect(out).toContain('Pièce A = Salon &lt;1&gt;');
    expect(out).not.toContain('Lave-linge');
  });

  it('reste jusqu’à la fin du mois suivant, puis disparaît', () => {
    expect(reglagesHtml(doc, '2026-11-30')).not.toBe('');
    expect(reglagesHtml(doc, '2026-12-31')).not.toBe('');
    expect(reglagesHtml(doc, '2027-01-01')).toBe('');
    expect(reglagesHtml(doc, '2027-02-03')).toBe('');
  });

  it('vue foyer : une chambre regroupée est comptée, jamais nommée', () => {
    const grouped = reglagesHtml(doc, LAST, (r) => r === 'r2');
    expect(grouped).toContain('Une proposition concerne les chambres');
    expect(grouped).toContain('Salon');
    expect(grouped).not.toMatch(/Chambre\b|envoyé à l'IA/);
    // no bedroom kept by the AI: what was sent still names them all
    expect(reglagesHtml(doc, LAST, () => false)).not.toContain("envoyé à l'IA");
  });

  it('échappe le texte et dit les nombres non vérifiés', () => {
    const evil = reglagesHtml({ ...doc, verified: false, proposals: [{ ...line, markdown: '<img src=x>' }] }, LAST);
    expect(evil).not.toContain('<img');
    expect(evil).toContain('n’ont pas pu être vérifiés');
  });
});
