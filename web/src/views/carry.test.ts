// #1194: the card « Emporter mes saisies » while it is at work: « Annuler » pressed during the writing changes
// nothing to what is said (the entries are being replaced), and the passphrase of an old file is never kept.
import { beforeEach, expect, it, vi } from 'vitest';
import type { Dataset } from '../data';
import type { Handlers } from '../events';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  get length() {
    return mem.size;
  },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});
/** The card: what it says, its history included. */
const said: string[] = [];
const card = {
  set innerHTML(v: string) {
    said.push(v);
  },
  querySelector: () => null,
};
vi.stubGlobal('document', { baseURI: 'https://exemple.github.io/', getElementById: (id: string) => (id === 'carry-card' ? card : null), addEventListener: () => {} });

const app = await import('../app');
const { FORMAT, makeFile } = await import('../carried');
const { deriveKey } = await import('../crypto');
const { cardHandlers } = await import('../events');
const { recordSealParams } = await import('../sealed-notes');
await import('./carry');

const on = (kind: keyof Handlers, ...args: unknown[]) => cardHandlers().some((h) => (h[kind] as ((...a: unknown[]) => unknown) | undefined)?.(...args));
const click = (id: string) => on('click', { id, dataset: {} });
const pickFile = (text: string) => on('change', { id: 'carry-file', dataset: {}, files: [{ size: text.length, text: async () => text }], value: '' });
const last = () => said.at(-1) ?? '';
const INFO = { salt: btoa('sel-fictif-1234!'), iter: 600_000 };
const key = await deriveKey('phrase fictive', INFO);
const open = (k: CryptoKey) =>
  app.setDataset({ source: 'data', key: k, meta: { rooms: [], years: [2026], updated: '' }, records: [], tariffs: new Map(), temps: new Map(), weather: null, indoor: new Map(), linky: new Map(), offers: new Map(), pmax: new Map(), station: null } as unknown as Dataset);

async function aFile() {
  mem.set('intuis-history:budget', '900');
  recordSealParams('data', INFO, key);
  const { text } = await makeFile({ source: 'data', key }, '2026-12-30');
  mem.clear();
  return text;
}
beforeEach(() => {
  app.setDataset(null);
  mem.clear();
  said.length = 0;
});

it('« Annuler » pendant l’écriture : jamais « Rien n’a été changé », la reprise est dite', async () => {
  const text = await aFile();
  open(key);
  pickFile(text);
  await vi.waitFor(() => expect(last()).toContain('carry-diff'));
  said.length = 0;
  click('carry-import');
  click('carry-cancel');
  await vi.waitFor(() => expect(mem.get('intuis-history:budget')).toBe('900'));
  await new Promise((r) => setTimeout(r, 20));
  expect(said.join()).not.toContain('Rien n’a été changé');
  // before any writing, it does cancel
  mem.delete('intuis-history:budget');
  pickFile(text);
  await vi.waitFor(() => expect(last()).toContain('carry-diff'));
  click('carry-cancel');
  expect(last()).toContain('Reprise annulée. Rien n’a été changé');
});

it('fichier d’une autre clé : la phrase est lue une fois, son champ vidé, rien n’en est gardé ni redit', async () => {
  const text = await aFile();
  expect(JSON.parse(text).format).toBe(FORMAT);
  const NEW = { salt: btoa('autre-sel-fictif'), iter: 600_000 };
  const now = await deriveKey('phrase fictive', NEW);
  recordSealParams('data', NEW, now);
  open(now);
  pickFile(text);
  await vi.waitFor(() => expect(last()).toContain('id="carry-pass"'));
  const field = { value: 'mauvaise phrase' };
  const form = { id: 'carry-phrase', setAttribute: () => {}, querySelectorAll: () => [], querySelector: (s: string) => (s === '#carry-pass' ? field : { textContent: '', setAttribute: () => {} }) };
  const send = (phrase: string) => {
    field.value = phrase;
    on('submit', form, { preventDefault: () => {} });
    expect(field.value).toBe('');
  };
  send('mauvaise phrase');
  await vi.waitFor(() => expect(last()).toContain('Cette phrase n’ouvre pas le fichier'));
  expect(last()).toContain('id="carry-pass"'); // asked again
  await new Promise((r) => setTimeout(r));
  send('phrase fictive');
  await vi.waitFor(() => expect(last()).toContain('data-carry="budget"'));
  for (const no of ['phrase fictive', 'mauvaise phrase']) expect([...said, ...[...mem].flat()].join()).not.toContain(no);
});

it('chiffrement lourd : l’attente est dite et peinte avant de dériver la clé, et un second appui ne relance rien', async () => {
  const text = await aFile();
  const NEW = { salt: btoa('autre-sel-fictif'), iter: 600_000 };
  const now = await deriveKey('phrase fictive', NEW);
  recordSealParams('data', NEW, now);
  open(now);
  pickFile(text);
  await vi.waitFor(() => expect(last()).toContain('id="carry-pass"'));
  const frames: (() => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
  const derived = vi.spyOn(crypto.subtle, 'deriveKey');
  const parts: Record<string, { textContent: string; value: string; setAttribute: (k: string, v: string) => void }> = {};
  const attrs: string[] = [];
  const part = (s: string) => (parts[s] ??= { textContent: '', value: 'phrase fictive', setAttribute: (k, v) => void attrs.push(`${s} ${k}=${v}`) });
  const form = { id: 'carry-phrase', setAttribute: () => {}, querySelectorAll: () => [], querySelector: part };
  try {
    on('submit', form, { preventDefault: () => {} });
    on('submit', form, { preventDefault: () => {} });
    await new Promise((r) => setTimeout(r, 20));
    expect([derived.mock.calls.length, frames.length]).toEqual([0, 1]);
    expect(parts['#carry-wait'].textContent).toContain('quelques secondes');
    expect(attrs).toEqual(['#carry-unlock aria-disabled=true']);
    frames.shift()!();
    expect(derived).not.toHaveBeenCalled(); // the frame that shows it is being drawn
    frames.shift()!();
    await vi.waitFor(() => expect(last()).toContain('data-carry="budget"'));
    expect(derived).toHaveBeenCalledTimes(1);
  } finally {
    derived.mockRestore();
    vi.stubGlobal('requestAnimationFrame', undefined);
  }
});

it('une saisie refusée, affichée seulement : le téléchargement dit qu’elle n’est pas dans le fichier', async () => {
  const { keepRefused } = await import('./offpeak-state');
  open(key);
  keepRefused({ rows: [{ from: '22:00', to: '', since: '', season: '' }], shown: [], why: 'refusée' });
  click('carry-save');
  await vi.waitFor(() => expect(last()).toContain('Rien à emporter'));
  expect(last()).toMatch(/Pas emporté, car pas enregistré sur cet appareil\s: le dernier changement de «\sHeures creuses saisies\s»/);
});

it('« Annuler » pendant la comparaison : elle ne revient pas, et un autre fichier se choisit aussitôt', async () => {
  const text = await aFile();
  open(key);
  pickFile(text);
  click('carry-cancel');
  await new Promise((r) => setTimeout(r, 50));
  expect(last()).toContain('Reprise annulée');
  pickFile(text);
  click('carry-cancel');
  pickFile(text); // at once
  await vi.waitFor(() => expect(last()).toContain('carry-diff'));
});
