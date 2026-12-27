// Direction D « L'encre et la chaleur » (D139): the rules of the direction that a later change
// could undo without any other test noticing.
import { parse } from 'postcss';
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

  it('the flat rules of the other screens leave the simple view alone too', () => {
    // #922: the selectors as the parser reads them (several on a line, inside an @media, without
    // #view), from the title of the block to its end
    const own: string[] = [];
    const block = css.slice(css.lastIndexOf('/*', css.indexOf('direction D, the other screens')), css.lastIndexOf('/*', css.indexOf('end of direction D:')));
    parse(block).walkRules((r) => void own.push(...r.selectors));
    expect(own.length).toBeGreaterThanOrEqual(60);
    expect(own.filter((sel) => !sel.startsWith('body:not(.simple-nav) '))).toEqual([]);
  });

  it('the flat Accueil leaves the simple view alone (same #view[data-page=accueil])', () => {
    const rules = [...css.matchAll(/^[^\n{}]*#view\[data-page='accueil'\][^{]*\{/gm)].map((m) => m[0]).filter((r) => !r.includes(':is([data-page'));
    const flat = css.slice(css.indexOf('direction D, Accueil'));
    const own = [...flat.matchAll(/^([^\n{}/]*#view\[data-page='accueil'\][^{\n]*)[,{]$/gm)].map((m) => m[1]);
    expect(own.length).toBeGreaterThanOrEqual(8);
    expect(rules.length).toBeGreaterThan(0);
    for (const sel of own) expect(sel.startsWith('body:not(.simple-nav) '), sel).toBe(true);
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
