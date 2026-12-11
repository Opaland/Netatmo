// #736 (D115, proposée, à confirmer): one filter bar, one default per screen, in one place
// (AGENTS.md §5). Three guards:
// 1. every screen with a period draws it with periodBar (components.ts): no module writes its own
//    `.periodbar` nor a segmented control on a period key (`seg('home'`, `seg('meter'`…), and no
//    module reads a remembered period back with its own fallback (`HOME_PERIODS.some(`);
// 2. the defaults: the state of a new device (app.ts) and the reading of a stale value (the views
//    and the swipe of main.ts) give PERIOD_DEFAULT, « Mois » on Accueil, Pièces and Compteur,
//    « 12 mois » on Historique;
// 3. the bar itself: the period in segments, the secondary filters folded under one line (the fold
//    kept open across redraws, and what is painted at 390 px: e2e/demo.mjs).
import { describe, expect, it } from 'vitest';
import { periodBar } from './components';
import { HOME_PERIODS, PERIOD_DEFAULT, PERIOD_KEY, PERIOD_SCREENS, historyPeriod, screenPeriod } from './period-default';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
};
const src = new URL('./', import.meta.url);
const list = (dir: string) =>
  readdirSync(new URL(dir, src))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => `${dir}${f}`);
const sources = (): [string, string][] => [...list(''), ...list('views/')].map((f) => [f, readFileSync(new URL(f, src), 'utf8')]);
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/**
 * The exceptions, each with its reason (#736: « une raison écrite pour chaque exception »); the
 * test fails when one is no longer used, so the list cannot grow stale.
 */
const OWN_BAR_ALLOWED: { file: string; why: string }[] = [
  {
    file: 'views/explain.ts',
    why: 'Outils → Expliquer un mois : on y choisit LE mois à expliquer (une liste des mois des données), pas une période d’écran ; la mise en page de la barre seulement',
  },
];

/** `file: what` for every period control or fallback written outside its one place. */
export function ownPeriodControls(files: [string, string][]): string[] {
  const keys = Object.values(PERIOD_KEY).join('|');
  const found: string[] = [];
  for (const [file, text] of files) {
    const code = strip(text);
    const allowed = file === 'components.ts' || OWN_BAR_ALLOWED.some((x) => x.file === file);
    if (!allowed && /class=\\?["']periodbar\b/.test(code)) found.push(`${file}: une barre .periodbar écrite à la main`);
    for (const m of code.matchAll(new RegExp(`\\bseg\\(\\s*['"\`](${keys})['"\`]`, 'g'))) found.push(`${file}: seg('${m[1]}') hors de periodBar`);
    if (file !== 'period-default.ts' && /HOME_PERIODS\.some\(/.test(code)) found.push(`${file}: une lecture de la période avec son propre défaut`);
  }
  return found;
}

/** The screens whose period, in the state of a new device (DEFAULT of app.ts), is not PERIOD_DEFAULT's. */
export function ownStateDefaults(app: string): string[] {
  const block = /export const DEFAULT: State = \{([\s\S]*?)\n\};/.exec(strip(app))?.[1] ?? '';
  return PERIOD_SCREENS.filter((s) => !new RegExp(`\\n\\s*${PERIOD_KEY[s]}: PERIOD_DEFAULT\\.${s},`).test(block));
}

describe('#736: one filter bar, one default per screen', () => {
  // Stryker rewrites the mutated modules with its markers: the text guard is left to the normal run (A25)
  const mutating = sources().some(([, text]) => text.includes('stryMutAct_'));
  it.skipIf(mutating)('aucun écran ne garde sa propre commande de période', () => {
    expect(ownPeriodControls(sources())).toEqual([]);
  });
  it.skipIf(mutating)('each exception is still used', () => {
    for (const x of OWN_BAR_ALLOWED) expect(strip(readFileSync(new URL(x.file, src), 'utf8')), x.file).toMatch(/class=\\?["']periodbar\b/);
  });

  it('the guard sees a screen that draws its own control (seen red on each pattern)', () => {
    expect(ownPeriodControls([['views/x.ts', "`<div class=\"periodbar\">${seg('meter', r.period, HOME_PERIODS, 'Période')}</div>`"]])).toEqual([
      'views/x.ts: une barre .periodbar écrite à la main',
      "views/x.ts: seg('meter') hors de periodBar",
    ]);
    expect(ownPeriodControls([['meter.ts', "export const p = (v) => (HOME_PERIODS.some(([k]) => k === v) ? v : '12m');"]])).toHaveLength(1);
    expect(ownPeriodControls([['components.ts', '`<div class="periodbar" data-period-bar="x">`']])).toEqual([]);
  });

  it('D115 (proposée): « Mois » on Accueil, Pièces and Compteur, « 12 mois » on Historique', () => {
    expect(PERIOD_DEFAULT).toEqual({ accueil: 'month', pieces: 'month', compteur: 'month', historique: '12m' });
  });

  it.skipIf(mutating)('the state of a new device opens every screen on its default', () => {
    expect(ownStateDefaults(readFileSync(new URL('app.ts', src), 'utf8'))).toEqual([]);
  });

  it('the guard sees a state default written as a literal (seen red)', () => {
    const app = "export const DEFAULT: State = {\n  period: PERIOD_DEFAULT.historique,\n  home: PERIOD_DEFAULT.accueil,\n  meter: '12m',\n  pieces: PERIOD_DEFAULT.pieces,\n};";
    expect(ownStateDefaults(app)).toEqual(['compteur']);
  });

  it('a stale remembered value falls back to the default of its screen, a known one is kept', () => {
    for (const s of ['accueil', 'pieces', 'compteur'] as const) {
      expect(screenPeriod(s, undefined)).toBe(PERIOD_DEFAULT[s]);
      expect(screenPeriod(s, 'weekly')).toBe(PERIOD_DEFAULT[s]);
      expect(screenPeriod(s, '2025')).toBe(PERIOD_DEFAULT[s]);
      for (const [k] of HOME_PERIODS) expect(screenPeriod(s, k)).toBe(k);
    }
    expect(historyPeriod(undefined, [2025, 2026])).toBe('12m');
    expect(historyPeriod('month', [2025, 2026])).toBe('12m');
    expect(historyPeriod('2019', [2025, 2026])).toBe('12m');
    expect(historyPeriod('2025', [2025, 2026])).toBe('2025');
    for (const k of ['30d', '12m', 'all']) expect(historyPeriod(k, [2025])).toBe(k);
  });
});

describe('periodBar', () => {
  const bar = (more = false) =>
    periodBar({
      screen: 'historique',
      value: '12m',
      options: [['30d', '30 jours'], ['12m', '12 mois'], ['all', 'Tout']],
      scope: 'du 9 nov. 2025 au 8 nov. 2026 <b>',
      ...(more ? { more: { summary: 'Mois · Par usage', body: '<span id="in-fold"></span>' } } : {}),
    });

  it('draws the period on the state key of its screen, checked, with the scope escaped', () => {
    const b = bar();
    expect(b).toMatch(/^<div class="periodbar" data-period-bar="historique" data-period="12m"><div class="seg" role="radiogroup" aria-label="Période">/);
    expect([...b.matchAll(/data-set="(\w+)" data-value="(\w+)"/g)].map((m) => `${m[1]}=${m[2]}`)).toEqual(['period=30d', 'period=12m', 'period=all']);
    expect([...b.matchAll(/aria-checked="true"[^>]*data-value="(\w+)"/g)].map((m) => m[1])).toEqual(['12m']);
    expect(b).toContain('<p class="scope" aria-live="polite">du 9 nov. 2025 au 8 nov. 2026 &lt;b&gt;</p>');
    expect(b).not.toContain('<details');
  });

  it('folds the secondary filters under one line that says them, closed at first', () => {
    const b = bar(true);
    expect(b).toContain('<details class="fold filters-more"><summary>Filtres <span class="filters-now">· Mois · Par usage</span></summary><div class="controls"><span id="in-fold"></span></div></details>');
  });
});
