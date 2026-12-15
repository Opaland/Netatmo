// #733: one set of icons. Every icon of the interface is a symbol of the sprite of icons.ts, drawn
// by icon(), hidden from assistive tech, its label written as text next to it. Guards on the real
// files (read from disk, like design-usage.test.ts):
// 1. no emoji anywhere in the modules of the app (views, incidents.ts, insight.ts and the others),
//    comments included: their drawing changes from one system to another;
// 2. no Unicode glyph standing for an icon (⚙ ⚠ ✓ ▲ ▼ ○ ✕ ▸…) in the code of the modules and the
//    style sheets (comments left out: they may name the old glyph). Arrows in a sentence (« → »,
//    « ↔ ») are words, not icons: allowed.
import { describe, expect, it } from 'vitest';
import { GEAR, ICON_NAMES, icon, iconDataUrl, iconPath, spriteHtml } from './icons';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
};
const src = new URL('./', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, src), 'utf8');
const list = (dir: string) =>
  readdirSync(new URL(dir, src))
    .filter((f) => /\.(ts|css)$/.test(f) && !f.endsWith('.test.ts'))
    .map((f) => `${dir}${f}`);

/** Every module and style sheet of the app, and the two pages. */
const FILES = [...list(''), ...list('views/'), ...list('styles/')];
const files: Record<string, string> = Object.fromEntries(FILES.map((f) => [f, read(f)]));
files['../index.html'] = read('../index.html');
files['../composants.html'] = read('../composants.html');

/** An emoji: a character drawn as an emoji by default, or the selector that makes one (« ⚠️ »). */
const EMOJI = /\p{Emoji_Presentation}|️/u;
/** Glyphs that stood for icons (#733: check, warning, gear, triangles, circles, cross, sun…). */
const GLYPH = /[⚙⚠✓✔✗✘✕✖▲▼△▽▴▾▸▹◂◃▶◀►◄○●◯☀☼★☆⇄⌁]/u;

const stripComments = (s: string, css: boolean) =>
  css ? s.replace(/\/\*[\s\S]*?\*\//g, '') : s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/** `file:line: text` of every line that holds an emoji, comments included. */
export function emojiLines(fs: Record<string, string>): string[] {
  return Object.entries(fs).flatMap(([file, text]) =>
    text.split('\n').flatMap((l, i) => (EMOJI.test(l) ? [`${file}:${i + 1}: ${l.trim().slice(0, 80)}`] : [])),
  );
}
/** `file: text` of every line of code (comments left out) that holds a glyph standing for an icon. */
export function glyphLines(fs: Record<string, string>): string[] {
  return Object.entries(fs).flatMap(([file, text]) =>
    stripComments(text, !file.endsWith('.ts'))
      .split('\n')
      .flatMap((l) => (GLYPH.test(l) ? [`${file}: ${l.trim().slice(0, 80)}`] : [])),
  );
}

describe('icônes (#733)', () => {
  it('the guards read the files the issue names', () => {
    for (const f of ['incidents.ts', 'insight.ts', 'components.ts', 'main.ts', 'style.css', 'views/home.ts', 'views/insight.ts', 'views/incidents.ts']) expect(FILES).toContain(f);
  });

  it('no emoji in the app, comments included', () => {
    expect(emojiLines(files)).toEqual([]);
  });

  it('no glyph standing for an icon in the code and the style sheets', () => {
    expect(glyphLines(files)).toEqual([]);
  });

  it('the guards see what they guard', () => {
    expect(emojiLines({ 'views/x.ts': "const a = { power: '⚡' };" })).toHaveLength(1);
    expect(emojiLines({ 'views/x.ts': '// the issue « ⚠️ Jour inhabituel »' })).toHaveLength(1);
    expect(emojiLines({ 'views/x.ts': "const a = '👍';" })).toHaveLength(1);
    expect(emojiLines({ 'views/x.ts': "const a = 'PVGIS © Union européenne, radiateur ↔ module';" })).toEqual([]);
    expect(glyphLines({ 'views/x.ts': "const a = gain ? '▼' : '▲';" })).toHaveLength(1);
    expect(glyphLines({ 'views/x.ts': 'const a = `dans ⚙ Mon logement`;' })).toHaveLength(1);
    expect(glyphLines({ 'x.css': "a::before { content: '▸'; }" })).toHaveLength(1);
    expect(glyphLines({ 'views/x.ts': '// was ⚙ Mon logement\nconst a = `Paramètres → Mon logement`;' })).toEqual([]);
  });

  it('an icon is decoration: hidden from assistive tech, out of the tab order, drawn from the sprite', () => {
    for (const n of ICON_NAMES) {
      const s = icon(n, 'inline');
      expect(s).toMatch(/^<svg class="icon inline" [^>]*aria-hidden="true"[^>]*focusable="false"/);
      expect(s).toContain(`<use href="#i-${n}"/>`);
      expect(s).not.toMatch(/<title|aria-label/);
    }
    expect(GEAR.startsWith(icon('settings', 'inline'))).toBe(true);
  });

  it('the sprite holds one symbol per icon, and nothing else draws one', () => {
    const sprite = spriteHtml();
    expect(sprite).toMatch(/^<svg class="icon-sprite" aria-hidden="true"/);
    expect([...sprite.matchAll(/<symbol id="i-([\w-]+)"/g)].map((m) => m[1])).toEqual(ICON_NAMES);
    // one drawing per icon: two names for the same path would be two icons to keep in step
    expect(new Set(ICON_NAMES.map(iconPath)).size).toBe(ICON_NAMES.length);
    // the old local copy of the tab bar's icons (main.ts) is gone: icons.ts is the only one
    const copies = Object.entries(files).filter(([f, t]) => f !== 'icons.ts' && f.endsWith('.ts') && /\bstroke-linecap="round"/.test(t));
    expect(copies.map(([f]) => f)).toEqual([]);
  });

  it('a canvas gets the same drawing as an image, in a resolved colour', () => {
    const url = decodeURIComponent(iconDataUrl('power', '#123456').replace('data:image/svg+xml,', ''));
    expect(url).toContain(iconPath('power'));
    expect(url).toContain('stroke="#123456"');
  });

  it('the chevron of a fold (style.css) is the `next` icon of the sprite', () => {
    const d = /<path d="([^"]+)"/.exec(iconPath('next'))![1];
    expect(read('style.css')).toContain(`%3Cpath d='${d}'/%3E`);
  });
});
