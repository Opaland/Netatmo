// CHANGELOG plan asked by the owner (26/12): from v3.1 on, each version is split into the collector
// and the app, each with the same four headings in the same order (CONTRIBUTING.md § 3).
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

const PARTS = ['Moteur (collecteur)', 'Application'];
const HEADINGS = ['Nouveautés : fonctionnalités', 'Nouveautés : enablers', 'Bugs corrigés', 'Enablers techniques'];

/** What breaks the plan in the versions above v3.0 (older ones keep their form). */
function faults(text: string): string[] {
  const out: string[] = [];
  const versions = text.split(/^(?=## )/m).filter((s) => s.startsWith('## '));
  const old = versions.findIndex((s) => s.startsWith('## v3.0 '));
  for (const v of versions.slice(0, old)) {
    const name = v.split('\n')[0];
    const parts = v.split(/^(?=### )/m).filter((s) => s.startsWith('### '));
    const titles = parts.map((s) => s.split('\n')[0].slice(4));
    if (!titles.length) out.push(`${name}: no part`);
    if (titles.join() !== PARTS.filter((p) => titles.includes(p)).join()) out.push(`${name}: parts ${titles.join(', ')}`);
    for (const part of parts) {
      const found = [...part.matchAll(/^#### (.+)$/gm)].map((m) => m[1]);
      if (!found.length || found.join() !== HEADINGS.filter((h) => found.includes(h)).join()) out.push(`${name}: headings ${found.join(', ')}`);
      if (part.split(/^(?=#### )/m).slice(1).some((s) => !/^- /m.test(s))) out.push(`${name}: empty heading`);
    }
  }
  return old < 1 ? ['no version above v3.0'] : out;
}

describe('CHANGELOG plan', () => {
  it('holds from v3.1 on', () => {
    expect(faults(readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'))).toEqual([]);
  });

  it('names what breaks it', () => {
    const doc = (body: string) => `# H\n\n## v3.2 — x\n\n${body}\n## v3.0 — y\n\n- old\n`;
    expect(faults(doc('- flat'))).toEqual(['## v3.2 — x: no part']);
    expect(faults(doc('### Application\n\n#### Bugs corrigés\n\n- a\n\n### Moteur (collecteur)\n\n#### Bugs corrigés\n\n- b\n'))).toHaveLength(1);
    expect(faults(doc('### Application\n\n#### Divers\n\n- a\n'))).toHaveLength(1);
    expect(faults(doc('### Application\n\n#### Bugs corrigés\n\n'))).toEqual(['## v3.2 — x: empty heading']);
  });
});
