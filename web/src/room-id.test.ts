// #855 (AGENTS.md §5): the id of a room or module read back from this device is one rule,
// ROOM_ID (room-id.ts). It was written three times (app.ts, goal.ts, lower.ts): widened in one
// file only, parseState dropped on reload rooms whose goals stayed kept.
import { describe, expect, it } from 'vitest';
import { validGoals } from './goal';
import { validLower } from './lower';
import { ROOM_ID } from './room-id';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL, o: { recursive: true }) => string[];
};
const src = new URL('./', import.meta.url);
const HERE = 'room-id.test.ts';

/** Every TypeScript file of web/src (tests included, this one left out), with its text. */
function files(): [string, string][] {
  return readdirSync(src, { recursive: true })
    .filter((f) => f.endsWith('.ts') && !f.includes('node_modules') && f !== HERE)
    .map((f) => [f, readFileSync(new URL(f, src), 'utf8')]);
}

describe('identifiant de pièce : une seule règle (#855)', () => {
  it('l’expression de ROOM_ID n’est écrite qu’une fois, dans room-id.ts', () => {
    // the character class is enough to find a copy, whatever its length bound or anchors
    const copy = String.raw`[\w.:-]`;
    expect(ROOM_ID.source).toContain(copy);
    expect(files().filter(([, text]) => text.includes(copy)).map(([f]) => f)).toEqual(['room-id.ts']);
  });

  it('les objectifs et le niveau bas gardent les mêmes identifiants que ROOM_ID', () => {
    const ids = ['s', 'room:1', 'a.b-c_d', 'x'.repeat(64), 'x'.repeat(65), '', 'é', 'a b', 'a/b'];
    const kept = ids.filter((id) => ROOM_ID.test(id));
    expect(Object.keys(validGoals(Object.fromEntries(ids.map((id) => [id, 10]))))).toEqual(kept);
    expect(validLower({ rooms: ids }).rooms).toEqual(kept.slice(0, 8));
  });
});
