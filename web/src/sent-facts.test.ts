// v3.1 review: what an AI text was given (« Voir exactement ce qui a été envoyé à l'IA ») is shown in
// a block that scrolls. Five notes wrote it by hand, none reachable by the keyboard: one writer now.
import { describe, expect, it } from 'vitest';
import { sentFacts } from './insight';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL, o: { recursive: true }) => string[];
};
const src = new URL('./', import.meta.url);

describe('sentFacts', () => {
  it('a named block the keyboard can reach and scroll, the facts escaped', () => {
    const out = sentFacts({ piece: '<b>' });
    expect(out).toMatch(/^<pre class="facts-json" tabindex="0" role="group" aria-label="[^"]+">/);
    expect(out).toContain('&lt;b&gt;');
    expect(out).not.toContain('<b>');
  });

  it('is the only writer of that block (AGENTS.md § 5)', () => {
    const writers = readdirSync(src, { recursive: true })
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .filter((f) => readFileSync(new URL(f, src), 'utf8').includes('class="facts-json"'));
    expect(writers).toEqual(['insight.ts']);
  });
});
