// #840: an error while the dataset just opened is installed (the state fixed against it, the
// hooks of the views) leads to the error screen, as a rendering error does (#250). setDataset was
// called out of any `try`, after the unlock and at start-up: the promise was rejected unhandled
// and the page stayed on « Chargement », at every opening with « Rester connecté ».
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../data';

afterEach(() => vi.unstubAllGlobals());

describe('#840 showApp : installer les données puis dessiner, une erreur menant à son écran', () => {
  it('une erreur de setDataset montre « Affichage impossible », sans exception qui sorte', async () => {
    vi.resetModules();
    const root = { innerHTML: '' };
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    vi.stubGlobal('document', {
      baseURI: 'https://exemple.github.io/',
      getElementById: (id: string) => (id === 'app' ? root : { addEventListener: () => undefined }),
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { showApp } = await import('./lock');
    // a dataset whose records cannot be read: initDefaults throws while installing it
    const broken = { meta: { rooms: [], years: [2025] }, records: null } as unknown as Dataset;
    expect(() => showApp(broken)).not.toThrow();
    expect(String(root.innerHTML)).toContain('Affichage impossible');
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});
