// #317 (S-7.25, étape 5): the views and style sheets only use the design system. Two guards on
// the real files (read from disk, like tokens.test.ts):
// 1. no colour and no font size outside the tokens (styles/tokens*.css) in the style sheets and
//    the views — the few exceptions are listed in ALLOWED below, each with its reason;
// 2. none of the old message and on/off classes comes back (`.notice`, `.stale`, `.error`,
//    `.ok`, `.ko`, `.toggle`, `.check`, `.settings-msg`): alert() / alertHtml(), switchField(),
//    radioField() and formMsg() of components.ts replace them; #732: nor the old labels
//    (`.badge`, `.badge-ok`, `.badge-warn`, `.badge-suspect`, `.pill`, `.status-pill`): one `.tag`
//    in five tones (tag.ts), whose colours no other rule restyles.
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
};
const src = new URL('./', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, src), 'utf8');
const list = (dir: string, ext: string) =>
  readdirSync(new URL(dir, src))
    .filter((f) => f.endsWith(ext) && !f.endsWith('.test.ts'))
    .map((f) => `${dir}${f}`);

/** Every style sheet of the app except the token files themselves. */
const CSS = list('', '.css');
/** Every module that writes markup or styles: the views and the shell. */
const TS = [...list('', '.ts'), ...list('views/', '.ts')];

const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/** Declarations `property: value` of a style sheet (selectors and @media conditions left out). */
function declarations(css: string): { prop: string; value: string }[] {
  const out: { prop: string; value: string }[] = [];
  for (const m of stripCss(css).matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) out.push({ prop: m[1], value: m[2].trim() });
  return out;
}

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/;
const FUNC = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/;
const NAMED = /\b(?:white|black|red|green|blue|gray|grey|yellow|orange|purple|pink|brown|silver|navy)\b/;
/** A colour literal in a declaration value (a token, transparent, currentColor or a system colour pass). */
const colourLiteral = (value: string) => HEX.test(value) || FUNC.test(value) || NAMED.test(value.replace(/var\([^)]*\)/g, ''));
/** A font size built from tokens only: var(--font-…), possibly bounded by viewport units. */
const tokenFontSize = (value: string) =>
  value === 'inherit' || /^[\s,()]*$/.test(value.replace(/var\(--font-[a-z0-9-]+\)/g, '').replace(/\b(?:min|max|clamp)\(/g, '(').replace(/\d+(?:\.\d+)?vw/g, ''));

/**
 * The exceptions, kept short. `file` + exact literal; the test fails if one is no longer used,
 * so the list cannot grow stale.
 */
const ALLOWED: { file: string; literal: string; why: string }[] = [
  { file: 'style.css', literal: 'font: 100%/1.5 system-ui', why: 'base size of the page: 100 % of the system text size, the root of every --font-* (rem)' },
  { file: 'style.css', literal: 'font: -apple-system-body', why: 'iPhone: the Dynamic Type size of the system' },
  { file: 'manifest.ts', literal: "'#f9f9f8'", why: 'theme colour of the web app manifest: a literal (= --sand-2, checked by manifest.test.ts)' },
  { file: 'qr.ts', literal: 'fill="#fff"', why: 'a QR code stays black on white to be read, whatever the theme' },
  { file: 'qr.ts', literal: 'fill="#000"', why: 'a QR code stays black on white to be read, whatever the theme' },
  { file: 'charts.ts', literal: "'rgba(255,255,255,0.55)'", why: 'ECharts takes resolved colours: pattern ink of high contrast (dark)' },
  { file: 'charts.ts', literal: "'rgba(0,0,0,0.5)'", why: 'ECharts takes resolved colours: pattern ink of high contrast (light)' },
  { file: 'charts.ts', literal: "'rgba(255,255,255,0.7)'", why: 'ECharts: fallback of the hatch colour when --surface-card cannot be read' },
  { file: 'chart-theme.ts', literal: "'rgba(128,128,128,0.12)'", why: 'ECharts: shadow of the axis pointer, the same grey in every theme' },
];
const allowed = (file: string, text: string) => ALLOWED.some((a) => a.file === file && text.includes(a.literal));

/** Colour or font-size literals of the app outside the tokens: `file: text`. */
export function offTokenUses(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.css')) {
      for (const { prop, value } of declarations(text)) {
        const line = `${prop}: ${value}`;
        if (allowed(file.split('/').pop()!, line)) continue;
        if (colourLiteral(value)) found.push(`${file}: ${line}`);
        else if (prop === 'font-size' && !tokenFontSize(value)) found.push(`${file}: ${line}`);
        else if (prop === 'font' && value !== 'inherit') found.push(`${file}: ${line}`);
      }
    } else {
      const code = stripTs(text);
      // colour literals in strings (a CSS colour, an SVG fill, an inline style)
      const lits = [...code.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[0]);
      for (const lit of lits) {
        for (const m of lit.matchAll(/(?<=[:=('"`,]\s?)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?=['"`;\s])|\b(?:rgba?|hsla?)\([^)]*\)/g)) {
          const at = lit.indexOf(m[0]);
          const ctx = lit.slice(Math.max(0, at - 6), at + m[0].length + 1);
          if (!allowed(file.split('/').pop()!, ctx) && !allowed(file.split('/').pop()!, lit)) found.push(`${file}: ${ctx}`);
        }
      }
      // a font size written in a view (inline style) is a token too
      for (const m of code.matchAll(/font-size\s*:\s*([^;"'`]+)/g)) if (!tokenFontSize(m[1].replace(/\$\{[^}]*\}/g, 'var(--font-x)').trim())) found.push(`${file}: font-size:${m[1]}`);
    }
  }
  return found;
}

/**
 * #734: spacings and radii come from the scales too. A margin, a padding, a gap or a radius (and
 * their longhands) is written with `var(--space-…)`, resp. `var(--radius-…)`, a sum of steps in a
 * calc(), 0, a percentage or em — never in px, and never with the other scale. The steps are on
 * the 4 px grid (checked below), so is any sum of them. Inset, width, height, offsets of a mark
 * and ECharts paddings (canvas) are outside the rule.
 */
const SPACING_PROP = /^(?:margin|padding|gap|row-gap|column-gap)(?:-[a-z]+)*$/;
const RADIUS_PROP = /^border(?:-[a-z]+)*-radius$/;
/** The exceptions, `file` + exact `prop: value`; the test fails if one is no longer used. */
const SPACING_ALLOWED: { file: string; literal: string; why: string }[] = [
  {
    file: 'style.css',
    literal: 'padding: 0 var(--space-4) calc(max(84px, var(--tabbar-h, 0px) + 19px) + env(safe-area-inset-bottom))',
    why: 'the room left under the page for the tab bar (#747): its measured height plus a margin, not a step of spacing',
  },
  { file: 'style.css', literal: 'margin-left: -1px', why: 'centres the 3 px mark of a gauge on its value: half its width, not a spacing' },
];
const PX = /(?<![\w.-])-?\d*\.?\d+px\b/;
/** Spacing or radius literals outside the scales: `file: prop: value`. */
export function offScaleSpacing(files: Record<string, string>): string[] {
  const found: string[] = [];
  const check = (file: string, prop: string, value: string) => {
    const spacing = SPACING_PROP.test(prop);
    if (!spacing && !RADIUS_PROP.test(prop)) return;
    const line = `${prop}: ${value}`;
    if (SPACING_ALLOWED.some((a) => a.file === file.split('/').pop() && a.literal === line)) return;
    const bare = value.replace(/var\((?:[^()]|\([^()]*\))*\)/g, '');
    const wrongScale = spacing ? /var\(--radius-/.test(value) : /var\(--space-/.test(value);
    if (PX.test(bare) || wrongScale) found.push(`${file}: ${line}`);
  };
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.css')) {
      for (const { prop, value } of declarations(text)) check(file, prop, value);
    } else {
      // an inline style of a view: `padding:6px`, `border-radius:${r}px`
      for (const m of stripTs(text).matchAll(/(?<![\w-])((?:margin|padding|gap|row-gap|column-gap)(?:-[a-z]+)*|border(?:-[a-z]+)*-radius)\s*:\s*([^;"'`]+)/g))
        check(file, m[1], m[2].replace(/\$\{[^}]*\}px/g, '0px').replace(/\$\{[^}]*\}/g, 'x').trim());
    }
  }
  return found;
}

/** The old classes: none may be set by a view, nor styled by a sheet. #732: the old labels too. */
export const OLD_CLASSES = [
  ...['notice', 'stale', 'error', 'ok', 'ko', 'toggle', 'check', 'settings-msg'],
  ...['badge', 'badge-ok', 'badge-warn', 'badge-suspect', 'pill', 'status-pill', 'pill-long', 'pill-short'],
];

/** Old classes set by a view (`class="…"`, className, classList) or styled by a sheet: `file: class`. */
export function oldClassUses(files: Record<string, string>): string[] {
  const found: string[] = [];
  const old = new Set(OLD_CLASSES);
  const bad = (tokens: string[]) => tokens.filter((t) => old.has(t));
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.css')) {
      const names = OLD_CLASSES.join('|');
      for (const m of stripCss(text).matchAll(new RegExp(`\\.(${names})(?![\\w-])`, 'g'))) found.push(`${file}: .${m[1]}`);
      continue;
    }
    const code = stripTs(text);
    for (const m of code.matchAll(/class="([^"]*)"/g)) {
      // static words, plus the words its ${…} parts may give (`${ok ? 'ok' : 'ko'}`, not a compared value)
      const chunks = [m[1].replace(/\$\{[^}]*\}/g, ' '), ...[...m[1].matchAll(/(?:[?:]|\|\||&&)\s*'([^']*)'/g)].map((q) => q[1])];
      for (const c of chunks) for (const t of bad(c.split(/\s+/).filter(Boolean))) found.push(`${file}: class="${t}"`);
    }
    for (const m of code.matchAll(/classList\.(?:add|toggle|replace)\(\s*'([^']+)'|className\s*=\s*['`]([^'`]*)['`]/g)) {
      for (const t of bad((m[1] ?? m[2]).split(/\s+/))) found.push(`${file}: ${t} (classList / className)`);
    }
  }
  return found;
}

/**
 * #732: the classes of the label component, and its own rules — the only ones that may give a
 * `.tag` a colour. A `tag-…` class outside the list (a sixth tone) or a rule elsewhere that colours
 * a label (`.year-verdict.good .tag { color: … }`, the scattered variants of before) fails.
 */
const TAG_CLASSES = new Set(['tag', 'tag-info', 'tag-good', 'tag-warn', 'tag-bad', 'tag-state', 'tag-long', 'tag-short']);
const TAG_OWN_RULES = new Set(['.tag', '.tag-info', '.tag-good', '.tag-warn', '.tag-bad', '.tag-state', '.tag-state .dot']);
const COLOUR_PROP = /^(?:color|background(?:-color)?|border(?:-[a-z]+)*-color|border(?:-(?:top|right|bottom|left))?|outline(?:-color)?|fill|stroke|box-shadow|--tag-[a-z]+)$/;
export function tagFaults(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.css')) {
      for (const r of rules(text)) {
        if (!/\.tag(?![\w-])|\.tag-/.test(r.selector) || TAG_OWN_RULES.has(r.selector)) continue;
        for (const d of r.decls) if (COLOUR_PROP.test(d.prop)) found.push(`${file}: ${r.selector} { ${d.prop} }`);
      }
      for (const m of stripCss(text).matchAll(/\.(tag-[\w-]+)/g)) if (!TAG_CLASSES.has(m[1])) found.push(`${file}: .${m[1]}`);
      continue;
    }
    const code = stripTs(text);
    for (const m of code.matchAll(/class="([^"]*)"/g)) {
      const words = [m[1].replace(/\$\{[^}]*\}/g, ' '), ...[...m[1].matchAll(/'([^']*)'/g)].map((q) => q[1])].flatMap((c) => c.split(/\s+/));
      for (const w of words) if (/^tag-/.test(w) && !TAG_CLASSES.has(w)) found.push(`${file}: class="${w}"`);
    }
  }
  return found;
}

/** Rules of a style sheet: { selector, decls } (the rules inside an @media come out one by one). */
function rules(css: string): { selector: string; decls: { prop: string; value: string }[] }[] {
  return [...stripCss(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim().replace(/\s+/g, ' '),
    decls: [...`${m[2]};`.matchAll(/([a-z0-9-]+)\s*:\s*([^;]+);/g)].map((d) => ({ prop: d[1], value: d[2].trim() })),
  }));
}
/** What a rule may set on a select besides the one look of the base rule: its place, not its look. */
const PLACING = /^(?:width|max-width|min-width|box-sizing|flex(?:-[a-z]+)?|margin(?:-[a-z]+)?|grid-[a-z-]+|justify-self|align-self|order)$/;
/**
 * #402: rules that restyle a select outside the base rule (`select { … }` in style.css, and the
 * `button, input, select` reset): `file: selector { prop }`.
 */
/** The selectors of a list, split on the commas outside parentheses (`:is(a, b)` stays whole). */
function splitSelectors(list: string): string[] {
  const out = [''];
  let depth = 0;
  for (const c of list) {
    depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (c === ',' && depth === 0) out.push('');
    else out[out.length - 1] += c;
  }
  return out;
}

export function selectRestyles(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (!file.endsWith('.css')) continue;
    for (const r of rules(text)) {
      // a select inside :has() is a condition on the subject, not the subject (#594: a table of fields)
      const subject = (s: string) => s.trim().replace(/:has\((?:[^()]|\([^()]*\))*\)/g, '');
      if (!splitSelectors(r.selector).some((s) => /(?:^|[\s>+~(])select(?![\w-])/.test(subject(s)))) continue;
      if (r.selector === 'select' || r.selector === 'button, input, select') continue;
      for (const d of r.decls) if (!PLACING.test(d.prop)) found.push(`${file}: ${r.selector} { ${d.prop} }`);
    }
  }
  return found;
}

/**
 * #409: the accent (iris) is for actions and selection, never for data. The colours given to a
 * gauge, a share bar, a legend or a chart series in the views: `file: text`. No exception: the
 * setpoint lines, the last data in iris, are a reference (`--series-reference`, dashed) since the
 * owner's decision closing the v1.7 (docs/bmad/revues/v1.7.md, § 5, decision 2).
 */
const ACCENT_DATA_ALLOWED: { file: string; literal: string }[] = [];
export function accentData(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.css')) {
      for (const r of rules(text)) {
        for (const d of r.decls) {
          if (/^--seq-\d$/.test(d.prop) && /iris|#5b5bd6/i.test(d.value)) found.push(`${file}: ${d.prop}: ${d.value}`);
          if (/\.gauge\b/.test(r.selector) && /^background/.test(d.prop) && /--accent\b/.test(d.value)) found.push(`${file}: ${r.selector} { ${d.prop}: ${d.value} }`);
        }
      }
      continue;
    }
    const code = stripTs(text);
    for (const m of code.matchAll(/[^\n]*(?:color:\s*'--accent'|cssVar\('--accent'\)|\?\?\s*'--accent'|var\(--\$\{[^}]*'accent'[^}]*\}\))[^\n]*/g)) {
      if (ACCENT_DATA_ALLOWED.some((a) => file.endsWith(a.file) && m[0].includes(a.literal))) continue;
      found.push(`${file}: ${m[0].trim().slice(0, 120)}`);
    }
  }
  return found;
}

/**
 * #435: the colours of the rooms (`--room-n`, `series()` of ui.ts) belong to the rooms: only ui.ts
 * hands them out (roomColor, moduleColor). Peak and off-peak hours have their own tokens
 * (`--tariff-*`, tariffColor); the other series take a series token (#446: a measure in
 * `--series-measure`, an estimate or a reference in `--series-reference`). The only exception is
 * the component gallery; the list cannot grow stale.
 */
const ROOM_COLOUR_ALLOWED: { file: string; literal: string }[] = [
  // the component gallery shows a list of rooms (composants.html)
  { file: 'demo-composants.ts', literal: "{ title: 'Chambres'" },
  { file: 'demo-composants.ts', literal: "{ title: 'Salon'" },
];
export function roomColourUses(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file === 'ui.ts' || file.startsWith('styles/')) continue;
    const code = file.endsWith('.css') ? stripCss(text) : stripTs(text);
    for (const m of code.matchAll(/[^\n]*(?:(?<![\w.$])series\(|--room-\d)[^\n]*/g)) {
      if (ROOM_COLOUR_ALLOWED.some((a) => file.endsWith(a.file) && m[0].includes(a.literal))) continue;
      found.push(`${file}: ${m[0].trim().slice(0, 120)}`);
    }
  }
  return found;
}

/** The text parts of the string literals of a module (the `${…}` of a template left out). */
function texts(code: string): string[] {
  const out: string[] = [];
  for (const m of stripTs(code).matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) {
    let s = m[2];
    // the strings inside a `${…}` are texts too (« ${low ? ' ⚠️' : ''} »)
    for (let i = 0; i < 5 && s.includes('${'); i++) s = s.replace(/\$\{([^{}]*)\}/g, (_, inner: string) => (out.push(...texts(inner)), ' '));
    out.push(s);
  }
  return out;
}
/**
 * #401: a warning says so with the icon of alert() / alertHtml(), not with an emoji; #406: a count
 * is agreed with its noun (plural() of glossary.ts), never « jour(s) ». In the texts of the views:
 * `file: text`. Left aside: the inline mark of the verdict of Accueil (« ⚠ hors Chambre enfant »,
 * hidden from assistive tech, #383) and the icons of the incident log (one per kind).
 */
const EMOJI_ALLOWED = [
  { file: 'views/home.ts', literal: '<span aria-hidden="true">⚠ </span>' },
  { file: 'incidents.ts', literal: '⚠' },
  { file: 'incidents.ts', literal: '🔋' },
];
/** #427: « Compté : » is written by countedNote / countedInner / countedText (components.ts) only. */
export function countedLiterals(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([file]) => !file.endsWith('.css') && file !== 'components.ts')
    .flatMap(([file, text]) => texts(text).filter((t) => /Compté[\s\u00a0]*:/.test(t)).map((t) => `${file}: « ${t.trim().slice(0, 50)} »`));
}
export function wordingFaults(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.css')) continue;
    for (const t of texts(text)) {
      for (const m of t.matchAll(/[\p{L}]{2,}\((?:s|x|es)\)/gu)) found.push(`${file}: « ${m[0]} »`);
      if (/[⚠🔋❗]/u.test(t) && !EMOJI_ALLOWED.some((a) => file.endsWith(a.file) && t.includes(a.literal))) found.push(`${file}: émoji d'avertissement « ${t.trim().slice(0, 50)} »`);
    }
  }
  return found;
}

const files = Object.fromEntries([...CSS, ...TS].map((f) => [f, read(f)]));

describe('design system usage (#317)', () => {
  it('no colour and no font size outside the tokens in the style sheets and the views', () => {
    expect(offTokenUses(files)).toEqual([]);
  });

  it('every exception of the list is still used (the list does not grow stale)', () => {
    for (const a of ALLOWED) {
      const text = Object.entries(files).find(([f]) => f.split('/').pop() === a.file)?.[1] ?? '';
      expect(text.includes(a.literal), `${a.file}: ${a.literal}`).toBe(true);
    }
  });

  it('#734: no spacing and no radius outside the scales (--space-*, --radius-*)', () => {
    expect(offScaleSpacing(files)).toEqual([]);
    for (const a of SPACING_ALLOWED) {
      const text = Object.entries(files).find(([f]) => f.split('/').pop() === a.file)?.[1] ?? '';
      expect(declarations(text).some((d) => `${d.prop}: ${d.value}` === a.literal), `${a.file}: ${a.literal}`).toBe(true);
    }
  });

  it('#734: the steps of the spacing scale are on the 4 px grid', () => {
    const steps = [...read('styles/tokens.primitives.css').matchAll(/--space-(\d+):\s*([\d.]+)px/g)].map((m) => [m[1], Number(m[2])] as const);
    expect(steps.length).toBeGreaterThanOrEqual(7);
    for (const [n, px] of steps) expect(px % 4, `--space-${n}: ${px}px`).toBe(0);
  });

  it('#734: the spacing guard sees what it guards', () => {
    expect(offScaleSpacing({ 'x.css': '.a { padding: 10px; }' })).toEqual(['x.css: padding: 10px']);
    expect(offScaleSpacing({ 'x.css': '.a { margin: 0 var(--space-2) 6px; gap: 2px var(--space-3); }' })).toHaveLength(2);
    expect(offScaleSpacing({ 'x.css': '@media (min-width: 760px) { .a { border-top-left-radius: 3px; padding-inline: 0.5px; } }' })).toHaveLength(2);
    expect(offScaleSpacing({ 'x.css': '.a { margin-block: -2px; }' })).toHaveLength(1);
    expect(offScaleSpacing({ 'x.css': '.a { padding: var(--radius-sm); border-radius: var(--space-1); }' })).toHaveLength(2);
    expect(offScaleSpacing({ 'views/x.ts': 'const a = `<p style="margin:6px 0">`;' })).toEqual(['views/x.ts: margin: 6px 0']);
    expect(offScaleSpacing({ 'views/x.ts': 'const a = `<i style="border-radius:${r}px">`;' })).toHaveLength(1);
    expect(
      offScaleSpacing({
        'x.css': '.a { padding: calc(var(--space-4) + var(--space-1)) 0; margin-block: calc(-1 * var(--space-1)); border-radius: 50%; padding-left: 1.2em; width: 12px; gap: 0; }',
        'views/x.ts': "const o = { padding: [8, 0, 0, 0], gaps: 3 }; const a = `<p style=\"margin:var(--space-1) 0\">`;",
      }),
    ).toEqual([]);
  });

  it('no old message or on / off class comes back', () => {
    expect(oldClassUses(files)).toEqual([]);
  });

  it('#732: one label component, `.tag` in five tones, coloured by its own rules only', () => {
    expect(tagFaults(files)).toEqual([]);
  });

  it('#732: the label guards see what they guard', () => {
    for (const old of ['badge', 'badge-ok', 'badge-warn', 'badge-suspect', 'pill', 'status-pill'])
      expect(oldClassUses({ 'views/x.ts': `const a = \`<span class="${old}">x</span>\`;` }), old).toEqual([`views/x.ts: class="${old}"`]);
    expect(oldClassUses({ 'views/x.ts': "const a = `<span class=\"pill ${ok ? 'ok' : 'warn'}\">`;" })).toEqual(['views/x.ts: class="pill"', 'views/x.ts: class="ok"']);
    expect(oldClassUses({ 'x.css': '.badge-warn { color: var(--state-bad); }\n.status-pill .dot {}' })).toEqual(['x.css: .badge-warn', 'x.css: .status-pill']);
    expect(tagFaults({ 'x.css': '.year-verdict.good .tag { background: var(--state-good-soft); }' })).toEqual(['x.css: .year-verdict.good .tag { background }']);
    expect(tagFaults({ 'x.css': '.tag-pink { --tag-fg: var(--room-2); }' })).toHaveLength(2);
    expect(tagFaults({ 'views/x.ts': "const a = `<span class=\"tag ${on ? 'tag-good' : 'tag-ok'}\">`;" })).toEqual(['views/x.ts: class="tag-ok"']);
    expect(offTokenUses({ 'x.css': '.tag-good { --tag-fg: #2a7e3b; }' })).toHaveLength(1);
    expect(tagFaults({ 'x.css': '.tag-good { --tag-fg: var(--state-good); }\n.top .tag-state { padding: 0; }', 'views/x.ts': 'const a = `<span class="${tagClass(\'good\')}">`;' })).toEqual([]);
  });

  it('#401, #406: no warning emoji, no « word(s) » in the texts of the app', () => {
    expect(wordingFaults(files)).toEqual([]);
  });

  it('#427: « Compté : » is written by the shared component only', () => {
    expect(countedLiterals(files)).toEqual([]);
    expect(files['components.ts']).toContain("const COUNTED = 'Compté :'");
    expect(countedLiterals({ 'views/x.ts': 'const a = `<p class="counted"><span class="counted-k">Compté :</span> ${t}</p>`; // Compté : ok' })).toHaveLength(1);
    expect(countedLiterals({ 'views/x.ts': "// « Compté : … » in a comment\nconst a = countedNote('x');" })).toEqual([]);
  });

  it('#406: one plural(), in glossary.ts (AGENTS.md §5)', () => {
    const copies = Object.entries(files).filter(([f, t]) => f !== 'glossary.ts' && /\b(?:const|function)\s+plural\b/.test(stripTs(t)));
    expect(copies.map(([f]) => f)).toEqual([]);
  });

  it('the wording guard sees what it guards', () => {
    expect(wordingFaults({ 'views/x.ts': 'const a = `${n} jour(s) au-dessus`;' })).toEqual(['views/x.ts: « jour(s) »']);
    expect(wordingFaults({ 'views/x.ts': "const a = `${h.low ? ' ⚠️' : ''}`;" })).toHaveLength(1);
    expect(wordingFaults({ 'views/x.ts': 'const a = get(s); const b = `${xs.map((s) => esc(s)).join(\', \')}`;' })).toEqual([]);
  });

  it('#402: one look for every select, defined once (other rules only place it)', () => {
    expect(selectRestyles(files)).toEqual([]);
  });

  it('#409: no data in the accent colour (gauges, bars, ramps, setpoint lines)', () => {
    expect(accentData({ ...files, 'styles/tokens.css': read('styles/tokens.css') })).toEqual([]);
    for (const a of ACCENT_DATA_ALLOWED) expect(files[a.file]?.includes(a.literal), `${a.file}: ${a.literal}`).toBe(true);
  });

  it('#435: the colours of the rooms are for the rooms (ui.ts), the tariffs have their own', () => {
    expect(roomColourUses(files)).toEqual([]);
    for (const a of ROOM_COLOUR_ALLOWED) expect(files[a.file]?.includes(a.literal), `${a.file}: ${a.literal}`).toBe(true);
    expect(roomColourUses({ 'views/x.ts': "{ name: 'Heures creuses', color: series(2), data }", 'x.css': '.hc { background: var(--room-3); }' })).toHaveLength(2);
    expect(roomColourUses({ 'views/x.ts': 'keepLastYear(o.series(1)); color: tariffColor(2)', 'ui.ts': 'return series(roomIndex(id));' })).toEqual([]);
  });

  it('the select and accent guards see what they guard', () => {
    expect(selectRestyles({ 'x.css': 'select { border-radius: 9px; }\n.form select { width: 100%; }' })).toEqual([]);
    expect(selectRestyles({ 'x.css': '.money-field input,\n.money-field select { padding: 10px; width: 100%; }' })).toEqual(['x.css: .money-field input, .money-field select { padding }']);
    expect(selectRestyles({ 'x.css': '@media (min-width: 1px) { .a > select { border: 0; } }' })).toHaveLength(1);
    expect(selectRestyles({ 'x.css': '.select { border: 0; }' })).toEqual([]);
    expect(selectRestyles({ 'x.css': '.t:has(td input, td select) td:first-child { white-space: normal; }' })).toEqual([]);
    expect(selectRestyles({ 'x.css': '.t:has(td input) select { padding: 0; }' })).toHaveLength(1);
    expect(accentData({ 'views/x.ts': "gauge({ value: 1, color: '--accent' })" })).toHaveLength(1);
    expect(accentData({ 'views/x.ts': "series: [{ name: 'Pic', color: cssVar('--accent'), data }]" })).toHaveLength(1);
    expect(accentData({ 'views/x.ts': "shareBar(o.share, o.color ?? '--accent')" })).toHaveLength(1);
    expect(accentData({ 'views/x.ts': "const a = `<span style=\"background:var(--${over ? 'bad' : 'accent'})\">`;" })).toHaveLength(1);
    expect(accentData({ 'x.css': ':root { --seq-4: var(--iris-9); }\n.gauge .fill { background: var(--gauge-color, var(--accent)); }' })).toHaveLength(2);
    expect(accentData({ 'views/x.ts': "color: cssVar('--series-measure')", 'x.css': '.btn { background: var(--accent); }' })).toEqual([]);
  });

  it('the guards see what they guard (a literal, an old class)', () => {
    expect(offTokenUses({ 'x.css': '.a { color: #fff; }' })).toEqual(['x.css: color: #fff']);
    expect(offTokenUses({ 'x.css': '.a { background: rgb(0 0 0 / 0.4); }' })).toHaveLength(1);
    expect(offTokenUses({ 'x.css': '.a { font-size: 1.5rem; }' })).toHaveLength(1);
    expect(offTokenUses({ 'x.css': '.a { font-size: min(var(--font-md), 7vw); color: var(--text); white-space: nowrap; }' })).toEqual([]);
    expect(offTokenUses({ 'views/x.ts': 'const a = `<h3 style="font-size:0.95rem">`;' })).toHaveLength(1);
    expect(offTokenUses({ 'views/x.ts': "const a = '<i style=\"color:#c00;\">'; // #214" })).toHaveLength(1);
    expect(offTokenUses({ 'views/x.ts': "const a = 'issue #214'; // #c00" })).toEqual([]);
    expect(oldClassUses({ 'views/x.ts': 'const a = `<p class="notice">`;' })).toEqual(['views/x.ts: class="notice"']);
    expect(oldClassUses({ 'views/x.ts': "const a = `<p class=\"msg ${ok ? 'ok' : 'ko'}\">`;" })).toHaveLength(2);
    expect(oldClassUses({ 'views/x.ts': 'const a = `<label class="toggle"><input type="checkbox">`;' })).toHaveLength(1);
    expect(oldClassUses({ 'views/x.ts': "el.classList.add('stale');" })).toHaveLength(1);
    expect(oldClassUses({ 'views/x.ts': 'const a = `<span class="tag tag-good">`;' })).toEqual([]);
    expect(oldClassUses({ 'x.css': '.check input { width: 1px; }\n.tag-good { color: var(--x); }\n.lazy-error {}' })).toEqual(['x.css: .check']);
  });
});
