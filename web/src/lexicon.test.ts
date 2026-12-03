import { describe, expect, it } from 'vitest';
import { GLOSSARY, TERMS, findTerm } from './lexicon';
import { INSTALL_GUIDE, lexiconOrder } from './views/aide';
import { SETTINGS, parseRoute } from './router';

const load = async <T>(rel: string): Promise<T> => (await import(/* @vite-ignore */ new URL(rel, import.meta.url).href)) as T;
const fsName = 'node:fs';
const { existsSync } = (await import(/* @vite-ignore */ fsName)) as { existsSync: (u: URL) => boolean };

describe('lexique de toute l’appli (#748)', () => {
  it('couvre les termes demandés par #748', () => {
    for (const t of ['kva', 'cop', 'dju', 'talon', 'signature', 'consigne', 'climat', 'hc'] as const) expect(TERMS).toContain(t);
  });

  it('chaque terme reconnaît son propre nom à l’écran', () => {
    for (const t of TERMS) expect(findTerm(GLOSSARY[t].label, [t])?.t, t).toBe(t);
  });

  it('reconnaît les mots tels que l’appli les écrit', () => {
    const cases: [string, string, string][] = [
      ['Base 6 kVA, HP/HC', 'kva', 'kVA'],
      ['HP/HC sur 12 mois', 'hc', 'HP'],
      ['en heures pleines', 'hc', 'heures pleines'],
      ['le chauffage par degré-jour', 'dju', 'degré-jour'],
      ['12 DJU de moins', 'dju', 'DJU'],
      ['un COP de 3', 'cop', 'COP'],
      ['Consignes de la semaine', 'consigne', 'Consignes'],
      ['Délestage : 3 jours', 'delestage', 'Délestage'],
      ['à climat égal', 'climat', 'climat égal'],
      ['Écart à la signature', 'signature', 'signature'],
      ['le talon de la nuit', 'talon', 'talon'],
      ['12,4 kWh/m²', 'kwh', 'kWh'],
    ];
    for (const [text, t, word] of cases) {
      const hit = findTerm(text);
      expect(hit?.t, text).toBe(t);
      expect(text.slice(hit!.at, hit!.at + hit!.len), text).toBe(word);
    }
  });

  it('ne prend pas un mot qui n’est pas le terme', () => {
    for (const text of ['écart de 3 hPa', 'une copie du contrat', 'talonnette', 'consignation', 'MWh produits', 'chc']) expect(findTerm(text), text).toBeNull();
  });

  it('rend le premier terme du texte, quel que soit l’ordre du lexique', () => {
    expect(findTerm('la veille coûte en kWh')?.t).toBe('veille');
    expect(findTerm('3 kWh de veille')?.t).toBe('kwh');
  });

  it('le balayage lit les mêmes motifs que l’appli (une seule liste, AGENTS.md §5)', async () => {
    const { lexiconMatches } = await load<{ lexiconMatches: () => [string, string, string][] }>('../e2e/lexique.mjs');
    expect(lexiconMatches()).toEqual(TERMS.map((t) => [t, GLOSSARY[t].match.source, GLOSSARY[t].match.flags]));
  });
});

describe('⚙ Aide et lexique (#748)', () => {
  it('est une page des paramètres, à son adresse', () => {
    expect(SETTINGS.aide).toBe('Aide et lexique');
    expect(parseRoute('#parametres-aide')).toEqual({ page: 'parametres', section: 'aide' });
  });

  it('liste chaque terme une fois, par ordre alphabétique', () => {
    const order = lexiconOrder();
    expect([...order].sort()).toEqual([...TERMS].sort());
    const labels = order.map((t) => GLOSSARY[t].label.toLowerCase());
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, 'fr')));
  });

  it('renvoie au guide d’installation du dépôt, qui existe', () => {
    expect(INSTALL_GUIDE).toMatch(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/main\/docs\/INSTALLER\.md$/);
    expect(existsSync(new URL('../../docs/INSTALLER.md', import.meta.url))).toBe(true);
  });
});
