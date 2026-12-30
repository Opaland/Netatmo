// Two tabs of the app (two copies of the module over one storage): what one adds to a list is never
// erased by the other, and what the device could not write is kept until the lock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
let full = false;
let key: CryptoKey;
async function tab() {
  vi.resetModules();
  const notes = await import('./local-store');
  const shutters = await import('./shutters');
  const change = (f: (now: string[]) => string[], name = 'invoices') => notes.updateNote(name, 'data', key, list, [], f);
  return { ...notes, ...shutters, change, read: (name = 'invoices') => notes.loadNote(name, 'data', key, list, []) };
}

beforeEach(async () => {
  full = false;
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
    key: () => null,
    length: 0,
  });
  key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
});
afterEach(() => vi.unstubAllGlobals());

describe('notes en liste, deux onglets', () => {
  it('l’ajout et le retrait partent de ce que l’appareil garde, pas de la liste affichée', async () => {
    const [a, b] = [await tab(), await tab()];
    await a.change(() => ['janvier']);
    expect(await b.read()).toEqual(['janvier']); // what b shows
    await a.change((now) => [...now, 'mars']);
    expect(await b.change((now) => [...now, 'mai'])).toEqual({ value: ['janvier', 'mars', 'mai'], kept: true });
    await a.change((now) => now.filter((x) => x !== 'janvier'));
    expect(await b.read()).toEqual(['mars', 'mai']);
  });

  it('deux changements coup sur coup : aucun ne se perd', async () => {
    const a = await tab();
    await Promise.all([a.change((now) => [...now, 'un']), a.change((now) => [...now, 'deux'])]);
    expect(await a.read()).toEqual(['un', 'deux']);
  });

  it('en même temps dans les deux onglets : l’un attend la fin de l’autre, mais pas un onglet gelé', async () => {
    let held: Promise<unknown> = Promise.resolve();
    const request = (_: string, o: { signal: AbortSignal }, act: () => Promise<unknown>) => {
      const run = Promise.race([held, new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)))]).then(act);
      return (held = run);
    };
    vi.stubGlobal('navigator', { locks: { request } });
    const [a, b] = [await tab(), await tab()];
    await Promise.all([a.change((now) => [...now, 'un']), b.change((now) => [...now, 'deux'])]);
    expect(await a.read()).toEqual(['un', 'deux']);
    held = new Promise(() => {}); // never given back
    expect((await b.change((now) => [...now, 'trois'])).kept).toBe(true);
    expect(await a.read()).toEqual(['un', 'deux', 'trois']);
  });

  it('les soirs volets fermés aussi', async () => {
    const [a, b] = [await tab(), await tab()];
    a.changeNotes((now) => [...now, '2026-01-05'], 'data');
    expect(b.changeNotes((now) => [...now, '2026-01-06'], 'data')).toEqual(['2026-01-05', '2026-01-06']);
  });
});

describe('note que l’appareil n’a pas pu écrire', () => {
  it('se relit telle quelle, et s’écrit avec le changement suivant sans effacer l’autre onglet', async () => {
    const [a, b] = [await tab(), await tab()];
    await a.change(() => ['janvier']);
    full = true;
    expect(await a.change((now) => [...now, 'mars'])).toEqual({ value: ['janvier', 'mars'], kept: false });
    a.changeNotes((now) => [...now, '2026-01-05'], 'data');
    // the views forget their notes when another tab changes one, and read them again
    expect([await a.read(), a.noteKept('invoices', 'data'), a.noteKept('works', 'data')]).toEqual([['janvier', 'mars'], false, true]);
    expect(a.loadNotes('data')).toEqual(['2026-01-05']);
    full = false;
    await b.change((now) => [...now, 'avril']);
    expect((await a.change((now) => [...now, 'mai'])).value).toEqual(['janvier', 'avril', 'mars', 'mai']);
    expect([a.noteKept('invoices', 'data'), await b.read()]).toEqual([true, ['janvier', 'avril', 'mars', 'mai']]);
  });

  it('au verrouillage, elle est oubliée, même si l’écriture échoue après lui', async () => {
    const a = await tab();
    full = true;
    await a.change(() => ['janvier']);
    const late = a.change((now) => [...now, 'mars']);
    a.forgetUnsaved();
    await late;
    expect([await a.read(), a.noteKept('invoices', 'data')]).toEqual([[], true]);
  });
});
