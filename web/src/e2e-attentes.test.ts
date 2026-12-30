// #871 L21 (AGENTS.md §4): every walk of e2e/ waits for a state, never for a fixed delay. A delay long
// enough here is too short on a loaded runner, and hides what was waited for.
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string; readdirSync: (u: URL) => string[] };
const dir = new URL('../e2e/', import.meta.url);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'));

describe('e2e sans attente fixe', () => {
  it('lit les parcours', () => expect(files).toContain('demo.mjs'));
  it.each(files)('%s n’attend aucun délai fixe', (name) => {
    const lines = fs.readFileSync(new URL(name, dir), 'utf8').split('\n');
    expect(lines.flatMap((l, i) => (/waitForTimeout/.test(l) ? [`${name}:${i + 1}`] : []))).toEqual([]);
  });
});
