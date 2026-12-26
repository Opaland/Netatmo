import { describe, expect, it } from 'vitest';
import { LEGAL_REVIEW, SERVICES, legalHtml, stale } from './legal';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const juridique = () => readFileSync(new URL('../../docs/juridique.md', import.meta.url), 'utf8');

describe('cadre juridique (S-8.14)', () => {
  it('cites, dates and rates every service', () => {
    for (const s of SERVICES) {
      if (s.read !== null) {
        expect(s.read).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(s.read <= LEGAL_REVIEW).toBe(true);
      }
      expect(s.url).toMatch(/^https:\/\//);
      expect(['faible', 'moyen', 'élevé']).toContain(s.risk);
      expect(s.terms.length).toBeGreaterThan(20);
    }
    for (const name of ['Intuis', 'Netatmo', 'Conso API']) expect(SERVICES.some((s) => s.name.includes(name))).toBe(true);
  });

  it('flags a reading older than a year', () => {
    expect(stale('2026-11-09', '2027-11-09')).toBe(false);
    expect(stale('2026-11-09', '2027-11-11')).toBe(true);
    expect(legalHtml('2026-12-01')).not.toContain('<strong class="ko-red">à relire');
    expect(legalHtml('2028-01-01')).toContain('<strong class="ko-red">à relire');
  });

  // #365: the collector sends pseudonyms (collector/insights.py pseudonyms()), never room names;
  // the three surfaces (here, Paramètres → À propos, the analysis card) say the same.
  it('says that rooms reach the AI under a pseudonym, never their names', () => {
    const ia = SERVICES.find((s) => s.name.startsWith('Anthropic'))!;
    expect(ia.frame).toMatch(/pseudonyme/);
    expect(ia.frame).not.toMatch(/noms des pièces sont envoyés|et les noms des pièces/);
  });

  // #704: Meross is read through an unofficial API; its account terms are read by the owner (gesture
  // G2 of docs/bmad/revues/v3.1-cadrage.md), never claimed read here. Both surfaces say the same.
  it('says that Meross is an unofficial API and that its terms are not read, here and in docs/juridique.md', () => {
    const m = SERVICES.find((s) => s.name.startsWith('Meross'))!;
    expect(m, 'ligne Meross absente de legal.ts').toBeTruthy();
    expect(m.frame).toMatch(/API non officielle/);
    expect(m.frame).toMatch(/meross_iot.*MIT/);
    expect(m.read, 'conditions Meross prétendues lues').toBeNull();
    expect(m.terms).toMatch(/à vérifier par le propriétaire/);
    const html = legalHtml('2026-12-09');
    const item = html.slice(html.indexOf('Meross'), html.indexOf('</li>', html.indexOf('Meross')));
    expect(item).toMatch(/Conditions non lues par le projet : à vérifier par le propriétaire/);
    expect(item).not.toMatch(/Lu le/);
    const row = juridique().split('\n').find((l) => l.startsWith('| Meross'));
    expect(row, 'ligne Meross absente du tableau de docs/juridique.md').toBeTruthy();
    expect(row).toMatch(/\*\*API non officielle\*\*/);
    expect(row).toMatch(/meross_iot.*\*\*MIT\*\*/);
    expect(row).toMatch(/\*\*à vérifier par le propriétaire\*\*/);
    expect(row).toMatch(/\| non lues \|/);
  });

  // Every service of the app's page has its row in docs/juridique.md (keep in step, AGENTS.md §5).
  it('has every service of legal.ts in the table of docs/juridique.md', () => {
    const rows = juridique().split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Service') && !l.startsWith('| Issue'));
    for (const s of SERVICES) {
      const word = s.name.split(/[ (]/)[0];
      expect(rows.some((r) => r.replace(/\[|\]/g, '').startsWith(`| ${word}`)), `${s.name} absent de docs/juridique.md`).toBe(true);
    }
  });
});
