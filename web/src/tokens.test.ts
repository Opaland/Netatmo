// #310: every text / surface pair of the design tokens passes WCAG AA (4.5:1) in light and
// dark, AAA (7:1) in high contrast; graphical colours (usages, rooms, years, accent, focus,
// field outlines) reach 3:1 on the cards (WCAG 1.4.11). Reads the real CSS files.
import { afterAll, describe, expect, it } from 'vitest';
import { TAG_TONES } from './tag';

// Read from disk: vitest stubs CSS imports (even ?raw). No @types/node in this project.
const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const read = (f: string) => readFileSync(new URL(`./styles/${f}`, import.meta.url), 'utf8');
const primitives = read('tokens.primitives.css');
const semantic = read('tokens.css');

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]+;/g, '');
const css = strip(primitives) + strip(semantic);

interface Rule {
  media: string[];
  selector: string;
  decls: Map<string, string>;
  order: number;
}

/** Flat list of the rules (selector, enclosing @media conditions, declarations). */
function parse(src: string): Rule[] {
  const rules: Rule[] = [];
  const stack: string[] = [];
  const kinds: ('media' | 'rule')[] = [];
  let buf = '';
  let current: Rule | null = null;
  for (const ch of src) {
    if (ch === '{') {
      const head = buf.trim();
      buf = '';
      if (head.startsWith('@media')) {
        stack.push(head.slice(6).trim());
        kinds.push('media');
      } else {
        current = { media: [...stack], selector: head, decls: new Map(), order: rules.length };
        kinds.push('rule');
      }
    } else if (ch === '}') {
      const kind = kinds.pop();
      if (kind === 'rule' && current) {
        for (const d of buf.split(';')) {
          const i = d.indexOf(':');
          // every declaration, color-scheme included (#738: the dark blocks are compared whole)
          if (i > 0) current.decls.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
        }
        rules.push(current);
        current = null;
      } else stack.pop();
      buf = '';
    } else buf += ch;
  }
  return rules;
}

interface Env {
  dark: boolean;
  contrast: boolean;
  theme?: 'light' | 'dark';
}
const mediaOk = (m: string, e: Env) =>
  m.split(/\)\s*and\s*\(/).every((c) => {
    const q = c.replace(/[()]/g, '').trim();
    if (q === 'prefers-color-scheme: dark') return e.dark;
    if (q === 'prefers-contrast: more') return e.contrast;
    throw new Error(`media non gérée : ${q}`);
  });
function selectorOk(s: string, e: Env): number | null {
  if (s === ':root') return 1;
  if (s === ":root:where(:not([data-theme='light']))") return e.theme === 'light' ? null : 1;
  if (s === ":root[data-theme='dark']") return e.theme === 'dark' ? 2 : null;
  throw new Error(`sélecteur non géré : ${s}`);
}

const RULES = parse(css);
function tokens(e: Env): Map<string, string> {
  const out = new Map<string, string>();
  RULES.map((r) => ({ r, spec: r.media.every((m) => mediaOk(m, e)) ? selectorOk(r.selector, e) : null }))
    .filter((x) => x.spec !== null)
    .sort((a, b) => a.spec! - b.spec! || a.r.order - b.r.order)
    .forEach(({ r }) => r.decls.forEach((v, k) => out.set(k, v)));
  return out;
}
function resolve(t: Map<string, string>, name: string, depth = 0): string {
  const v = t.get(name);
  if (v === undefined || depth > 10) throw new Error(`jeton inconnu ${name}`);
  const m = v.match(/^var\((--[\w-]+)\)$/);
  return m ? resolve(t, m[1], depth + 1) : v;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** CIE76 colour difference ΔE*ab (sRGB → XYZ D65 → L*a*b*), as the design review measures it. */
function deltaE(a: string, b: string): number {
  const lab = (hex: string) => {
    const h = hex.replace('#', '');
    const [r, g, bl] = [0, 2, 4].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const f = (v: number) => (v > 216 / 24389 ? Math.cbrt(v) : ((24389 / 27) * v + 16) / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const THEMES: [string, Env][] = [
  ['clair', { dark: false, contrast: false }],
  ['sombre (système)', { dark: true, contrast: false }],
  ['sombre (data-theme)', { dark: false, contrast: false, theme: 'dark' }],
  ['clair forcé sur système sombre', { dark: true, contrast: false, theme: 'light' }],
  ['contraste élevé clair', { dark: false, contrast: true }],
  ['contraste élevé sombre (système)', { dark: true, contrast: true }],
  ['contraste élevé sombre (data-theme)', { dark: false, contrast: true, theme: 'dark' }],
];

const SURFACES = ['--surface-page', '--surface-card', '--surface-sunken', '--surface-raised'];
const TEXT_PAIRS: [string, string][] = [
  ...SURFACES.flatMap((s) => [['--text', s], ['--text-muted', s]] as [string, string][]),
  ['--accent-text', '--surface-card'],
  ['--accent-text', '--surface-page'],
  ['--accent-text', '--accent-soft'],
  ['--accent-ink', '--accent'],
  ['--accent-ink', '--accent-hover'],
  ['--usage-heating-text', '--surface-card'],
  ['--usage-water-text', '--surface-card'],
  ['--text', '--usage-heating-soft'],
  ['--text', '--usage-water-soft'],
  ['--text', '--state-warn-soft'],
  ...['good', 'warn', 'bad', 'info'].flatMap((s) => [
    [`--state-${s}`, '--surface-card'],
    [`--state-${s}`, '--surface-page'],
    [`--state-${s}`, `--state-${s}-soft`],
  ] as [string, string][]),
];
const GRAPHIC = [
  '--usage-heating',
  '--usage-water',
  '--accent',
  '--focus',
  '--border-strong',
  '--series-measure',
  '--series-reference',
  '--year-0',
  '--year-1',
  // #742: « Autres usages », the older years and the plan's ramp were 1.2 to 2.8:1, untested
  '--usage-other',
  '--year-2',
  '--year-3',
  ...Array.from({ length: 4 }, (_, i) => `--seq-${i + 2}`),
  ...Array.from({ length: 8 }, (_, i) => `--room-${i + 1}`),
  '--tariff-peak',
  '--tariff-offpeak',
];

/** Lowest ratio of each theme, printed at the end (npx vitest run src/tokens.test.ts). */
const report: string[] = [];
afterAll(() => console.log(`Contraste des jetons (#310)\n${report.join('\n')}`));

describe('jetons du design system (#310)', () => {
  for (const [name, env] of THEMES) {
    const t = tokens(env);
    const min = env.contrast ? 7 : 4.5;
    it(`${name} : textes ≥ ${min}:1`, () => {
      const fails: string[] = [];
      let lowest = Infinity;
      for (const [fg, bg] of TEXT_PAIRS) {
        const r = contrast(resolve(t, fg), resolve(t, bg));
        lowest = Math.min(lowest, r);
        if (r < min) fails.push(`${fg} sur ${bg} : ${r.toFixed(2)}`);
      }
      report.push(`${name} : texte ≥ ${lowest.toFixed(2)}:1`);
      expect(fails).toEqual([]);
    });
    it(`${name} : éléments graphiques ≥ 3:1 sur les cartes`, () => {
      const ratios = GRAPHIC.map((g) => [g, contrast(resolve(t, g), resolve(t, '--surface-card'))] as const);
      report.push(`${name} : graphiques ≥ ${Math.min(...ratios.map(([, r]) => r)).toFixed(2)}:1`);
      const fails = ratios
        .filter(([, r]) => r < 3)
        .map(([g, r]) => `${g} : ${r.toFixed(2)}`);
      expect(fails).toEqual([]);
    });
  }
  for (const [name, env] of THEMES) {
    it(`${name} : l'année la plus récente et la précédente se distinguent (≥ 3:1)`, () => {
      const t = tokens(env);
      expect(contrast(resolve(t, '--year-0'), resolve(t, '--year-1'))).toBeGreaterThanOrEqual(3);
    });
  }
  // #399: in dark, gold and brown were 9 apart (two bedrooms of the same beige). Every pair of
  // rooms, and every room against the two usages, at least 20 apart (CIE76 ΔE*ab), in each theme.
  for (const [name, env] of THEMES) {
    it(`${name} : couleurs de pièces à ΔE ≥ 20 deux à deux et des usages`, () => {
      const t = tokens(env);
      const rooms = Array.from({ length: 8 }, (_, i) => `--room-${i + 1}`);
      const fails: string[] = [];
      let lowest = Infinity;
      for (const [i, a] of rooms.entries())
        for (const b of [...rooms.slice(i + 1), '--usage-heating', '--usage-water']) {
          const d = deltaE(resolve(t, a), resolve(t, b));
          lowest = Math.min(lowest, d);
          if (d < 20) fails.push(`${a} / ${b} : ΔE ${d.toFixed(1)}`);
        }
      report.push(`${name} : pièces à ΔE ≥ ${lowest.toFixed(1)}`);
      expect(fails).toEqual([]);
    });
  }
  // #904: heating and hot water had the same lightness (L* 58.5 and 59.1): printed in black and white, or
  // for an eye without colours, only their place told them apart. At least 15 apart (L* of CIELAB).
  for (const [name, env] of THEMES) {
    it(`${name} : chauffage et eau chaude se distinguent sans la couleur (ΔL* ≥ 15)`, () => {
      const t = tokens(env);
      const L = (n: string) => 116 * Math.cbrt(luminance(resolve(t, n))) - 16;
      expect(Math.abs(L('--usage-heating') - L('--usage-water'))).toBeGreaterThanOrEqual(15);
    });
  }
  // #435: peak and off-peak hours were drawn in the colours of Salon and Chambre parentale. Their
  // own two tokens stay at least 20 apart from every room, from the two usages and from each
  // other, in each theme (the rule of the rooms, #399).
  for (const [name, env] of THEMES) {
    it(`${name} : couleurs des heures pleines / creuses à ΔE ≥ 20 des pièces, des usages et entre elles`, () => {
      const t = tokens(env);
      const others = [...Array.from({ length: 8 }, (_, i) => `--room-${i + 1}`), '--usage-heating', '--usage-water'];
      const fails: string[] = [];
      for (const [a, b] of [['--tariff-peak', '--tariff-offpeak'], ...['--tariff-peak', '--tariff-offpeak'].flatMap((x) => others.map((o) => [x, o]))]) {
        const d = deltaE(resolve(t, a), resolve(t, b));
        if (d < 20) fails.push(`${a} / ${b} : ΔE ${d.toFixed(1)}`);
      }
      expect(fails).toEqual([]);
      // the off-peak stripes of a schedule are drawn on its lane (#313: ≥ 3:1)
      expect(contrast(resolve(t, '--tariff-offpeak'), resolve(t, '--surface-sunken'))).toBeGreaterThanOrEqual(3);
    });
  }
  // #446: the series that are not rooms (a measure, a reference, an estimate) take the two ink
  // tokens, never a room colour. Both stay at least 20 apart from every room, usage and tariff and
  // from each other; the ink of an appliance also from « Veille » and « Non attribué », its
  // neighbours in Usages › Autres usages en détail.
  for (const [name, env] of THEMES) {
    it(`${name} : jetons de série à ΔE ≥ 20 des pièces, des usages, des tarifs et entre eux`, () => {
      const t = tokens(env);
      const others = [...Array.from({ length: 8 }, (_, i) => `--room-${i + 1}`), '--usage-heating', '--usage-water', '--tariff-peak', '--tariff-offpeak'];
      const pairs = [
        ['--series-measure', '--series-reference'],
        ['--series-measure', '--usage-standby'],
        ['--series-measure', '--usage-other'],
        ...['--series-measure', '--series-reference'].flatMap((x) => others.map((o) => [x, o])),
      ];
      const fails: string[] = [];
      for (const [a, b] of pairs) {
        const d = deltaE(resolve(t, a), resolve(t, b));
        if (d < 20) fails.push(`${a} / ${b} : ΔE ${d.toFixed(1)}`);
      }
      expect(fails).toEqual([]);
    });
  }
  // #738: in dark, the measure took the near white of the text (sand d12): « Puissance maximale » in
  // dazzling bars. It stays ≥ 20 apart (ΔE*ab, the distinction threshold of #399) from the text, and
  // is no more contrasted on the cards than step 11 of the warm grey (sand d11, the muted text):
  // both thresholds of presentation, set at judgment. Its distance from the tariffs (#446) is
  // held by the test of the series tokens above.
  for (const [name, env] of THEMES.filter(([, e]) => e.theme === 'dark' || (e.dark && e.theme !== 'light'))) {
    it(`${name} : la série de mesure n'est pas le blanc du texte (cran 11)`, () => {
      const t = tokens(env);
      const measure = resolve(t, '--series-measure');
      expect(deltaE(measure, resolve(t, '--text'))).toBeGreaterThanOrEqual(20);
      const card = resolve(t, '--surface-card');
      expect(contrast(measure, card)).toBeLessThanOrEqual(contrast(resolve(t, '--sand-d11'), card) * 1.15);
    });
  }
  // #742: a colour that is only drawn (a line, a bar, a cell) reaches 3:1 on the card (GRAPHIC).
  // The palest step of the plan's ramp (--seq-1, « the least ») stays paler: each room of the plan
  // is then outlined, by a token itself ≥ 3:1 on the card (plan.css), and its value is written on it.
  // The ramp darkens step by step; neighbours that the eye must tell apart stay ≥ 12 apart (ΔE*ab):
  // a threshold of presentation, set at judgment (AGENTS.md §2), above the 10.8 of the old dark
  // ramp (sand d8 / d10); the rooms' 20 (#399) left no room under the 3:1 floor.
  const NEIGHBOURS = 12;
  const planCss = readFileSync(new URL('./plan.css', import.meta.url), 'utf8');
  for (const [name, env] of THEMES) {
    it(`${name} : rampe du plan et années anciennes lisibles sur les cartes (#742)`, () => {
      const t = tokens(env);
      const card = resolve(t, '--surface-card');
      const fails: string[] = [];
      const seq = Array.from({ length: 5 }, (_, i) => contrast(resolve(t, `--seq-${i + 1}`), card));
      seq.slice(1).forEach((r, i) => r <= seq[i] && fails.push(`--seq-${i + 2} pas plus marqué que --seq-${i + 1}`));
      for (let i = 1; i < 5; i++) {
        const d = deltaE(resolve(t, `--seq-${i}`), resolve(t, `--seq-${i + 1}`));
        if (d < NEIGHBOURS) fails.push(`--seq-${i} / --seq-${i + 1} : ΔE ${d.toFixed(1)}`);
      }
      const outline = /\.plan-room\s*\{[^}]*\bstroke:\s*var\((--[\w-]+)\)/.exec(planCss)?.[1];
      if (!outline) fails.push('.plan-room sans contour (plan.css)');
      else if (contrast(resolve(t, outline), card) < 3) fails.push(`contour du plan ${outline} sous 3:1`);
      for (const [a, b] of [['--year-1', '--year-2'], ['--year-1', '--year-3'], ['--usage-other', '--usage-standby']]) {
        const d = deltaE(resolve(t, a), resolve(t, b));
        if (d < NEIGHBOURS) fails.push(`${a} / ${b} : ΔE ${d.toFixed(1)}`);
      }
      expect(fails).toEqual([]);
    });
  }
  // #738: the dark tokens are written twice, for the system's dark (unless « Clair » is chosen) and for
  // « Sombre » chosen on the device, and the high-contrast dark ones twice as well: CSS cannot say
  // « this media query or this attribute » in one selector. Each pair is held equal here, whole
  // (every token, color-scheme too), rather than by a comment. One source through light-dark() was
  // set aside: charts.ts reads the tokens as strings (getPropertyValue) for ECharts, which would get
  // « light-dark(…) » unresolved, and shadows, color-scheme and the four high-contrast cases are not
  // colours of two themes.
  const block = (media: string[], selector: string) => {
    const found = RULES.filter((r) => r.selector === selector && r.media.join(' | ') === media.join(' | '));
    expect(found, `${media.join(' | ') || '(sans media)'} ${selector}`).toHaveLength(1);
    return Object.fromEntries(found[0].decls);
  };
  const SYSTEM_DARK = ":root:where(:not([data-theme='light']))";
  const CHOSEN_DARK = ":root[data-theme='dark']";
  it('sombre : le bloc du système et celui de « Sombre » choisi sont identiques', () => {
    const system = block(['(prefers-color-scheme: dark)'], SYSTEM_DARK);
    expect(Object.keys(system).length).toBeGreaterThan(50);
    expect(block([], CHOSEN_DARK)).toEqual(system);
  });
  it('contraste élevé sombre : le bloc du système et celui de « Sombre » choisi sont identiques', () => {
    const system = block(['(prefers-contrast: more) and (prefers-color-scheme: dark)'], SYSTEM_DARK);
    expect(Object.keys(system).length).toBeGreaterThan(30);
    expect(block(['(prefers-contrast: more)'], CHOSEN_DARK)).toEqual(system);
  });
  it('ΔE*ab : valeurs de référence', () => {
    expect(deltaE('#ffffff', '#000000')).toBeCloseTo(100, 0);
    expect(deltaE('#cbb99f', '#dbb594')).toBeLessThan(10); // ancien or / brun du sombre
  });
  it('les couleurs de pièces sont distinctes entre elles et des usages', () => {
    const t = tokens(THEMES[0][1]);
    const all = [...GRAPHIC.slice(-8), '--usage-heating', '--usage-water', '--year-0'].map((g) => resolve(t, g).toLowerCase());
    expect(new Set(all).size).toBe(all.length);
  });
});

// #732: the label component (`.tag`, style.css) in its five tones and its two forms. Its colours are
// read in style.css (the rules `.tag`, `.tag-<tone>`, `.tag-state`, `.tag-state .dot`), never
// copied here, then resolved in every theme: the words of each tone on its fill reach 4.5:1 (7:1 in
// high contrast); in the « pastille d'état » form, the words on the neutral box too, and the dot of
// each tone 3:1 on it (WCAG 1.4.11).
const styleCss = readFileSync(new URL('./style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** Declarations of the top-level rules of a sheet whose selector is exactly `selector`. */
export function topRule(css: string, selector: string): Map<string, string> {
  const out = new Map<string, string>();
  let depth = 0;
  let head = '';
  let body = '';
  for (const ch of css) {
    if (ch === '{') {
      depth++;
      if (depth === 1) body = '';
      else head = '';
      continue;
    }
    if (ch === '}') {
      if (depth === 1 && head.trim().replace(/\s+/g, ' ') === selector)
        for (const d of body.split(';')) {
          const i = d.indexOf(':');
          if (i > 0) out.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
        }
      depth--;
      if (depth === 0) head = '';
      continue;
    }
    if (depth === 0) head += ch;
    else if (depth === 1) body += ch;
  }
  return out;
}
/** The token a declaration names: `var(--x)` → `--x` (anything else is not a token: it fails). */
const tokenOf = (v: string | undefined, what: string): string => {
  const m = v?.match(/^var\((--[\w-]+)\)$/);
  if (!m) throw new Error(`${what} : « ${v} » n'est pas un jeton`);
  return m[1];
};
/** For a tone, the tokens of its fill and of its words, as style.css sets them. */
export function toneTokens(css: string, tone: string): { bg: string; fg: string } {
  const rule = topRule(css, tone === 'neutral' ? '.tag' : `.tag-${tone}`);
  return { bg: tokenOf(rule.get('--tag-bg'), `${tone} --tag-bg`), fg: tokenOf(rule.get('--tag-fg'), `${tone} --tag-fg`) };
}

describe('étiquettes : un seul composant, cinq tons (#732)', () => {
  it('style.css a exactement les cinq tons de tag.ts, et le composant peint ses deux variables', () => {
    const tones = [...styleCss.matchAll(/(?:^|\})\s*\.tag-([a-z]+)\s*\{[^}]*--tag-fg/g)].map((m) => m[1]);
    expect(['neutral', ...tones].sort()).toEqual([...TAG_TONES].sort());
    const base = topRule(styleCss, '.tag');
    expect(base.get('background')).toBe('var(--tag-bg)');
    expect(base.get('color')).toBe('var(--tag-fg)');
    expect(topRule(styleCss, '.tag-state .dot').get('background')).toBe('var(--tag-fg)');
  });
  for (const [name, env] of THEMES) {
    const t = tokens(env);
    const min = env.contrast ? 7 : 4.5;
    it(`${name} : chaque ton ≥ ${min}:1, la pastille d'état lisible et son rond ≥ 3:1`, () => {
      const fails: string[] = [];
      const state = topRule(styleCss, '.tag-state');
      const box = resolve(t, tokenOf(state.get('background'), 'tag-state background'));
      const words = contrast(resolve(t, tokenOf(state.get('color'), 'tag-state color')), box);
      if (words < min) fails.push(`pastille d'état : texte ${words.toFixed(2)}`);
      for (const tone of TAG_TONES) {
        const { bg, fg } = toneTokens(styleCss, tone);
        const r = contrast(resolve(t, fg), resolve(t, bg));
        if (r < min) fails.push(`${tone} : ${fg} sur ${bg} ${r.toFixed(2)}`);
        const dot = contrast(resolve(t, fg), box);
        if (dot < 3) fails.push(`${tone} : rond ${fg} ${dot.toFixed(2)}`);
      }
      expect(fails).toEqual([]);
    });
  }
  it('la lecture des règles voit ce qu’elle lit', () => {
    const css = '.tag { --tag-bg: var(--a); --tag-fg: var(--b); }\n@media (x) { .tag { --tag-fg: #fff; } }\n.tag-good { --tag-bg: var(--c); --tag-fg: var(--d); }';
    expect(toneTokens(css, 'neutral')).toEqual({ bg: '--a', fg: '--b' });
    expect(toneTokens(css, 'good')).toEqual({ bg: '--c', fg: '--d' });
    expect(() => toneTokens('.tag-bad { --tag-bg: var(--a); --tag-fg: #b8290d; }', 'bad')).toThrow(/pas un jeton/);
  });
});
