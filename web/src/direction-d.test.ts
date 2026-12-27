// Direction D « L'encre et la chaleur » (D139): the rules of the direction that a later change
// could undo without any other test noticing.
import postcss from 'postcss'; // a dependency of Vite, which reads the same file
import { describe, expect, it } from 'vitest';

// no node types in this project: the same typed dynamic import as decisions.test.ts
const fsName = 'node:fs';
const { existsSync, readFileSync } = (await import(/* @vite-ignore */ fsName)) as {
  existsSync: (u: URL) => boolean;
  readFileSync: (u: URL, enc: 'utf8') => string;
};

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('./style.css');
const tokens = read('./styles/tokens.css');

/** The blocks of tokens.css that set both tokens, as [value of a, value of b]. */
function pairs(a: string, b: string): [string, string][] {
  const value = (block: string, name: string) => block.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
  return tokens
    .split(/\n(?=\s*:root)/)
    .map((block: string) => [value(block, a), value(block, b)])
    .filter((p): p is [string, string] => p[0] !== undefined && p[1] !== undefined);
}

/** The selectors of a flat block of the style sheet, from its title comment to its « end of » one. */
function flatSelectors(sheet: string, block: string): string[] {
  const out: string[] = [];
  let state: 'before' | 'in' | 'after' = 'before';
  for (const node of postcss.parse(sheet).nodes) {
    if (node.type === 'comment') {
      const title = node.text.replace(/^-+\s*/, '');
      if (title.startsWith(`direction D, ${block}`)) state = 'in';
      else if (title === `end of direction D, ${block}`) state = 'after';
    } else if (state === 'in') {
      if (node.type === 'rule') out.push(...node.selectors);
      else if (node.type === 'atrule') node.walkRules((r) => void out.push(...r.selectors));
    }
  }
  if (state !== 'after') throw new Error(`style.css: « end of direction D, ${block} » not found`);
  return out;
}

describe('direction D (D139)', () => {
  it('the interface is in ink: in every theme the accent is the colour of the text', () => {
    const blocks = pairs('--accent', '--text');
    expect(blocks.length).toBe(6); // light, dark twice, high contrast light, high contrast dark twice
    for (const [accent, text] of blocks) expect(accent).toBe(text);
  });

  it('the focus ring keeps a colour of its own, never the ink', () => {
    for (const [focus, text] of pairs('--focus', '--text')) expect(focus).not.toBe(text);
  });

  it('high contrast dark is a step of its own: black page, white text, a border that shows', () => {
    const blocks = tokens.split(/\n(?=@media|:root\[)/).filter((b: string) => b.includes('--surface-page: #000000'));
    expect(blocks.length).toBe(2); // system dark and « Sombre » chosen
    for (const b of blocks) {
      expect(b).toMatch(/--text: #ffffff;/);
      expect(b).toMatch(/--border: #a3a29a;/);
      expect(b).toMatch(/--accent-ink: #000000;/);
    }
  });

  // #922: read by a parser, the block ends where its own comment says. A rule of a flat block names
  // the full view first, whatever it targets, on its own line or not, inside an @media or not.
  it.each([
    ['Accueil', 8],
    ['the other screens', 12],
  ])('the flat rules leave the simple view alone: %s', (block, atLeast) => {
    const own = flatSelectors(css, block);
    expect(own.length).toBeGreaterThanOrEqual(atLeast);
    expect(own.filter((sel) => !sel.startsWith('body:not(.simple-nav) '))).toEqual([]);
  });

  it('the reader of a flat block sees each way of touching the simple view', () => {
    const sheet = (rule: string) => `/* ---- direction D, X (D139) */\n${rule}\n/* ---- end of direction D, X */\n.after { color: red; }`;
    expect(flatSelectors(sheet('.card { border: 0; }'), 'X')).toEqual(['.card']);
    expect(flatSelectors(sheet('body:not(.simple-nav) #view .a, #view .b { border: 0; }'), 'X')).toEqual(['body:not(.simple-nav) #view .a', '#view .b']);
    expect(flatSelectors(sheet('@media (min-width: 1px) {\n  #view .c { border: 0; }\n}'), 'X')).toEqual(['#view .c']);
    expect(() => flatSelectors('/* ---- direction D, X (D139) */ .a { border: 0; }', 'X')).toThrow('end of direction D, X');
  });

  it('a control in ink without fill nor outline is underlined', () => {
    expect(css).toMatch(/button\.link \{\s*text-decoration: underline;/);
    expect(css).toMatch(/\.btn\.tertiary \{[^}]*text-decoration: underline;/);
  });

  it('every font the style sheet names is a file of the app, never another site', () => {
    const urls = [...css.matchAll(/@font-face\s*\{[^}]*?url\('([^']+)'\)/g)].map((m) => m[1]);
    expect(urls.length).toBe(6);
    for (const u of urls) {
      expect(u).toMatch(/^\.\/fonts\/[\w-]+\.woff2$/);
      expect(existsSync(new URL(u, import.meta.url)), u).toBe(true);
    }
    expect(css.match(/font-display: swap/g)?.length).toBe(6);
  });

  it('the fonts work offline and under the CSP: precached, never inlined as data:', () => {
    const vite = read('../vite.config.ts');
    expect(vite).toMatch(/globPatterns: \['\*\*\/\*\.\{[^}]*woff2[^}]*\}'\]/);
    expect(vite).toMatch(/assetsInlineLimit: \(file\) => \(file\.endsWith\('\.woff2'\) \? false : undefined\)/);
    expect(read('../index.html')).not.toMatch(/font-src[^;"]*data:/);
  });
});
