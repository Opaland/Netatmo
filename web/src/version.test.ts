// The release number is written once (package.json); pyproject.toml, the lock file and the
// CHANGELOG must agree, and Paramètres → À propos shows it with three short points.
import { describe, expect, it } from 'vitest';
import { APP_VERSION, WHATS_NEW, versionCard } from './version';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('release version', () => {
  it('is the same everywhere', () => {
    const pkg = JSON.parse(read('../package.json')) as { version: string };
    const lock = JSON.parse(read('../package-lock.json')) as { version: string; packages: Record<string, { version: string }> };
    expect(APP_VERSION).toBe(pkg.version);
    expect([lock.version, lock.packages[''].version]).toEqual([pkg.version, pkg.version]);
    expect(/^version = "(.+)"$/m.exec(read('../../pyproject.toml'))?.[1]).toBe(pkg.version);
    expect(/^## v(\d+\.\d+\.\d+) /m.exec(read('../../CHANGELOG.md'))?.[1]).toBe(pkg.version);
  });

  it('is shown with three points in plain words', () => {
    expect(WHATS_NEW).toHaveLength(3);
    for (const point of WHATS_NEW) expect(point).not.toMatch(/#\d|\bD\d/);
    const card = versionCard();
    expect(card).toMatch(new RegExp(`<summary><h2>Version ${APP_VERSION.replaceAll('.', '\\.')}</h2>`));
    expect(card.match(/<li>/g)).toHaveLength(3);
  });
});
