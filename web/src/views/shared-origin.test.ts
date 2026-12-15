// The live-site sweep of 15/12/2026 (deploy of #850): « opaland.github.io » in the shared-origin
// warning was one unbreakable word; with text at 200 % and the alert's SVG icon, overflow-wrap broke
// it in the middle of « github » (mot-coupe, Paramètres › Sécurité and À propos). Only the published
// site shows it: on 127.0.0.1 there is no warning. The host now breaks only after its dots.
import { describe, expect, it } from 'vitest';
import { breakAtDots } from '../host-break';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

describe("un nom d'hôte se coupe à ses points, jamais au milieu d'un mot", () => {
  it('une coupure possible après chaque point, aucune ailleurs', () => {
    expect(breakAtDots('opaland.github.io')).toBe('opaland.<wbr>github.<wbr>io');
    expect(breakAtDots('a&lt;b.github.io')).toBe('a&lt;b.<wbr>github.<wbr>io');
  });

  it("l'avertissement « Rester connecté » l'emploie pour chaque nom d'hôte qu'il écrit", () => {
    const src = readFileSync(new URL('./settings.ts', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('export function sharedOriginWarning'));
    const fn = body.slice(0, body.indexOf('\n}\n'));
    expect(fn).toContain('breakAtDots(esc(host))');
    expect(fn).not.toMatch(/\$\{esc\(host\)\}/);
  });
});
