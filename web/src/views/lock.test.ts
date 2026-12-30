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

describe('openError : la cause dite est la bonne', () => {
  async function said(online = true) {
    vi.resetModules();
    vi.stubGlobal('navigator', { onLine: online });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    vi.stubGlobal('document', { baseURI: 'https://exemple.github.io/', getElementById: () => null });
    return { ...(await import('./lock')), ...(await import('../data')), ...(await import('../crypto')) };
  }

  it('une requête coupée, dans les mots des trois moteurs : le site, jamais la phrase ni de l’anglais', async () => {
    const { openError } = await said();
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      expect(openError(new TypeError(m)), m).toMatch(/^Le site n’a pas pu être joint/);
    }
    expect(openError(new TypeError('x is undefined'))).toBe('Ouverture impossible : x is undefined'); // a bug stays one
  });

  it('hors ligne, une erreur du site, un fichier manquant, un format refusé', async () => {
    expect((await said(false)).openError(new TypeError('Failed to fetch'))).toBe('Données : disponible au prochain accès réseau.');
    const { openError, NoData, BadEnvelope, InsecureContext } = await said();
    expect(openError(new Error('data/meta.enc.json : HTTP 503'))).toMatch(/^Le site ne répond pas correctement \(HTTP 503\)/);
    expect(openError(new NoData('data/2025.enc.json'))).toMatch(/^Un fichier manque sur le site \(data\/2025\.enc\.json\)/);
    expect(openError(new BadEnvelope('Format inconnu'))).toBe('Format inconnu');
    expect(openError(new InsecureContext('HTTP'))).toBe('');
  });
});
