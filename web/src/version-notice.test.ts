// After « Recharger » (or a new visit on a newer build), the app says once which version is running,
// with a way to what is new.
import { describe, expect, it } from 'vitest';
import { seenVersionNotice } from './version-notice';

function store(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe('version vue', () => {
  it('première visite : rien à dire, la version est retenue', () => {
    const s = store();
    expect(seenVersionNotice(s, '3.3.0')).toBe(false);
    expect([...s.data.values()]).toEqual(['3.3.0']);
  });
  it('même version : rien', () => {
    const s = store();
    seenVersionNotice(s, '3.3.0');
    expect(seenVersionNotice(s, '3.3.0')).toBe(false);
  });
  it('version changée : dit une seule fois', () => {
    const s = store();
    seenVersionNotice(s, '3.2.0');
    expect(seenVersionNotice(s, '3.3.0')).toBe(true);
    expect(seenVersionNotice(s, '3.3.0')).toBe(false);
  });
  it('stockage refusé (navigation privée) : rien, sans erreur', () => {
    const s = { getItem: () => { throw new Error('refusé'); }, setItem: () => {} };
    expect(seenVersionNotice(s, '3.3.0')).toBe(false);
  });
});
