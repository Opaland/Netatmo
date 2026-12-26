// #841: the job that can sign the provenance of the site (S-8.10) runs no code of the repository nor of
// its dependencies. Were npm ci in it, any install script could ask for the OIDC token and have a file of
// its choice attested in the name of the repository.
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const deploy = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');

/** { job name: its text without the comment lines }. */
function jobs(yaml: string): Map<string, string> {
  const body = yaml.slice(yaml.indexOf('\njobs:\n') + 7);
  const out = new Map<string, string>();
  let name = '';
  for (const line of body.split('\n')) {
    if (line.trim().startsWith('#')) continue;
    const head = /^ {2}([\w-]+):\s*$/.exec(line);
    if (head) out.set((name = head[1]), '');
    else if (name) out.set(name, out.get(name) + line.replace(/\s+#.*$/, '') + '\n');
  }
  return out;
}

describe('attestation de provenance (#841)', () => {
  const all = jobs(deploy);
  const signing = [...all].filter(([, text]) => /attestations: write/.test(text));

  it('un seul job peut signer, et lui seul appelle l’attestation', () => {
    expect(signing.map(([name]) => name)).toEqual(['attestation']);
    expect([...all].filter(([, t]) => t.includes('actions/attest-build-provenance@')).map(([n]) => n)).toEqual(['attestation']);
    expect(all.get('build')).not.toMatch(/id-token|attestations/);
  });

  it('ce job n’installe rien et ne lance aucun code du dépôt', () => {
    const [, text] = signing[0];
    expect(text).not.toMatch(/actions\/checkout|actions\/setup-|\b(npm|npx|node|pip|python3?)\b|scripts\//);
    expect([...text.matchAll(/uses: ([\w/-]+)@/g)].map((m) => m[1])).toEqual(['actions/download-artifact', 'actions/attest-build-provenance']);
    expect(text).toContain('sha256sum --check --quiet --strict SHA256SUMS');
  });

  it('rien n’est publié sans son attestation', () => {
    expect(all.get('deploy')).toContain('needs: [build, attestation]');
  });
});
