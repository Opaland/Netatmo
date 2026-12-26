// #841: an action is referenced by the SHA of a commit, never by a tag that can be moved: the code a
// job runs tomorrow (with its secrets and its write permissions) is the code read today. The version
// stays in a comment, which Dependabot (github-actions, .github/dependabot.yml) updates with the SHA.
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
};
const workflows = new URL('../../.github/workflows/', import.meta.url);

/** The `uses:` of a workflow that are not « owner/repo@<40 hex> # vX… » (a local file is ours). */
export const unpinned = (yaml: string): string[] =>
  [...yaml.matchAll(/^\s*(?:- )?uses:\s*(.+?)\s*$/gm)]
    .map((m) => m[1])
    .filter((use) => !use.startsWith('./') && !/^[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+/.test(use));

describe('actions des workflows épinglées par SHA (#841)', () => {
  it('la garde voit une étiquette, un SHA sans version, et pas un fichier local', () => {
    expect(unpinned('      - uses: actions/checkout@v5\n')).toEqual(['actions/checkout@v5']);
    expect(unpinned(`        uses: a/b@${'0'.repeat(40)}\n`)).toHaveLength(1);
    expect(unpinned(`      - uses: a/b/c@${'0'.repeat(40)} # v1.2.3\n      - uses: ./.github/workflows/deploy.yml\n`)).toEqual([]);
  });

  it('aucune étiquette mobile dans .github/workflows', () => {
    const files = readdirSync(workflows).filter((f) => f.endsWith('.yml'));
    expect(files.length).toBeGreaterThan(10);
    expect(files.flatMap((f) => unpinned(readFileSync(new URL(f, workflows), 'utf8')).map((u) => `${f}: ${u}`))).toEqual([]);
  });
});
