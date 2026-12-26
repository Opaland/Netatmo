// #738: in high contrast the series also differ by a pattern, inked for the theme the page is drawn
// in. The ink followed the system alone: « Clair » chosen on a dark system gave white patterns on a
// light page. The theme chosen on the device ([data-theme], main.ts) comes first, the system after.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { darkTheme, decal } from './charts';

const LIGHT_INK = 'rgba(0,0,0,0.5)';
const DARK_INK = 'rgba(255,255,255,0.55)';

/** A page whose <html> carries `theme` (undefined: « Système ») on a system in `system` colours, high contrast asked. */
function page(theme: 'light' | 'dark' | undefined, system: 'light' | 'dark') {
  vi.stubGlobal('document', { documentElement: { dataset: theme ? { theme } : {} } });
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('prefers-contrast: more') || (q.includes('prefers-color-scheme: dark') && system === 'dark'),
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('#738 motifs du contraste élevé suivant le thème choisi', () => {
  const cases: [string, 'light' | 'dark' | undefined, 'light' | 'dark', string][] = [
    ['« Clair » choisi sur un système sombre', 'light', 'dark', LIGHT_INK],
    ['« Sombre » choisi sur un système clair', 'dark', 'light', DARK_INK],
    ['« Système », système sombre', undefined, 'dark', DARK_INK],
    ['« Système », système clair', undefined, 'light', LIGHT_INK],
  ];
  for (const [name, theme, system, ink] of cases)
    it(`${name} : motifs à l'encre du thème de la page`, () => {
      page(theme, system);
      expect(darkTheme()).toBe(ink === DARK_INK);
      for (const i of [1, 2, 3, 4, 5]) expect(decal(i)?.color).toBe(ink);
    });
  it('la première série reste unie', () => {
    page('light', 'dark');
    expect(decal(0)).toBeUndefined();
  });
});
