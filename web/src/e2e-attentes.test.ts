// #871 L21 (AGENTS.md §4): these walks wait for a state, never for a fixed delay. A delay long
// enough here is too short on a loaded runner, and hides what was waited for.
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

describe('e2e sans attente fixe', () => {
  it.each(['features.mjs', 'journee.mjs', 'retours.mjs', 'sweep.mjs'])('%s n’attend aucun délai fixe', (name) => {
    const lines = fs.readFileSync(new URL(`../e2e/${name}`, import.meta.url), 'utf8').split('\n');
    expect(lines.flatMap((l, i) => (/waitForTimeout/.test(l) ? [`${name}:${i + 1}`] : []))).toEqual([]);
  });
});
