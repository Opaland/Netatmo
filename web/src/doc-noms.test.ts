// The screens named in the documentation exist: tabs and tools are read from router.ts, so that a
// renamed screen reddens the sentence that still sends the reader to the old one.
import { describe, expect, it } from 'vitest';
import { TABS, TOOLS } from './router';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

const tabs: string[] = TABS.map(([, label]) => label);
const tools: string[] = Object.values(TOOLS);
/** Tabs of GitHub, not of the app. */
const GITHUB = ['Variables', 'Secrets', 'Actions'];

describe('noms d’écrans dans la documentation', () => {
  it('chaque « onglet X » du README est un onglet de l’application', () => {
    const named = [...read('README.md').matchAll(/onglets? \*?(\p{Lu}\p{L}+)/gu)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((n) => !tabs.includes(n) && !GITHUB.includes(n))).toEqual([]);
  });

  it('le README ne renvoie plus à un écran ou une carte disparus', () => {
    expect(read('README.md').match(/Synthèse|Qualité des données|\(Analyse\)|vue \*\*Confort\*\*/g)).toBeNull();
  });

  it.each(['README.md', 'CONTRIBUTING.md'])('chaque « Outils → … » de %s est un outil', (file) => {
    const named = [...read(file).matchAll(/Outils → (?:« )?([^\n»|),.]+)/g)].map((m) => m[1].replace(/\*/g, '').trim());
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((n) => !tools.some((t) => n.startsWith(t)))).toEqual([]);
  });
});
