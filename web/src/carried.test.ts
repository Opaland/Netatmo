// S-1.33 (#1194): the file of typed data. Every name the app stores is on one of the two lists (taken
// along, or left on the device); what must never leave does not; a refused file and a refusal change
// nothing; two devices with the same key show the same things after the import.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from './data';
import vector from './__fixtures__/kdf-vector.json';

const mem = new Map<string, string>();
let refuse: (k: string) => boolean = () => false;
vi.stubGlobal('localStorage', {
  get length() {
    return mem.size;
  },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (refuse(k)) throw new Error('QuotaExceededError');
    mem.set(k, String(v));
  },
  removeItem: (k: string) => void mem.delete(k),
});
vi.stubGlobal('document', { baseURI: 'https://exemple.github.io/', getElementById: () => null, addEventListener: () => {} });

/** solar.enc.json, where the location of the household is. */
let solarDoc: () => Promise<unknown> = () => Promise.resolve(null);
vi.mock('./data', async (original) => ({ ...(await original<object>()), loadSolarDoc: () => solarDoc() }));

const app = await import('./app');
const c = await import('./carried');
const { deriveKey, openLocal, sealLocal } = await import('./crypto');
const { recordSealParams } = await import('./sealed-notes');
const { forgetUnsaved, loadNote, noteKey, saveNote } = await import('./local-store');
const { validInvoices } = await import('./invoice');
const { budgetPref, planPref } = await import('./money');
const { tenant } = await import('./tenant');

const INFO = { salt: btoa('sel-fictif-1234!'), iter: 600_000 };
const key = await deriveKey('phrase fictive', INFO);
const otherKey = await deriveKey('ancienne phrase', INFO);
const home = { source: 'data', key };
const FEB = { from: '2026-01-01', to: '2026-02-28', amount: 200, kwh: 900, subscription: true, estimated: false };
const WOOD = { day: '2026-01-10', steres: 3, species: 'chene', moisture: 20, price: 240 };
const APR = { from: '2026-03-01', to: '2026-04-30', amount: 150, kwh: null, subscription: true, estimated: false };

/** The home opened, with what the household recorded (the encrypted meta). */
function household(meta: object) {
  app.setDataset({ source: 'data', key, meta: { rooms: [], years: [2026], updated: '', ...meta }, records: [], tariffs: new Map(), temps: new Map(), weather: null, indoor: new Map(), linky: new Map(), offers: new Map(), pmax: new Map(), station: null } as unknown as Dataset);
}

/** A device as it is after a reload: what is in memory is forgotten, `stored` is what it keeps. */
function device(stored: [string, string][] = []) {
  app.setDataset(null);
  solarDoc = () => Promise.resolve(null);
  refuse = () => false;
  forgetUnsaved();
  mem.clear();
  for (const [k, v] of stored) mem.set(k, v);
  app.setState({ ...app.DEFAULT, ...app.loadState('data') });
  mem.clear();
  for (const [k, v] of stored) mem.set(k, v);
}
const kept = () => [...mem].sort();
async function filled() {
  await saveNote('invoices', 'data', key, [FEB, APR]);
  await saveNote('acts', 'data', key, [{ id: 'g1', day: '2026-01-10', kind: 'autre', note: 'Joint neuf', seen: false }]);
  await saveNote('wood-draft', 'data', key, { purchases: [WOOD] });
  mem.set('intuis-history:budget', '1800');
  mem.set('intuis-history:budget-scope', 'home');
  mem.set('intuis-history:bill-plan', JSON.stringify({ monthly: 97, month: 6, count: 11 }));
  mem.set('intuis-history:tenant', JSON.stringify({ on: true, leaseFrom: '2025-09-01', leaseTo: null }));
  mem.set('intuis-history:shutters', '["2026-01-05","2026-01-06"]');
  app.keepState({ comfortThreshold: 18, roomGoals: { salon: 10 } });
}
const open = async (text: string, h = home) => {
  const f = await c.openFile(text, h);
  if ('error' in f) throw new Error(f.error);
  if ('derivation' in f) throw new Error('autre clé');
  return f;
};
const row = (rows: Awaited<ReturnType<typeof c.compare>>['rows'], id: string) => rows.find((r) => r.item.id === id);

beforeEach(() => device());

describe('#1194 chaque nom gardé sur l’appareil est classé : emporté, ou laissé', () => {
  /** Every name the sources store under, read in the code: a new one is on no list until someone chooses. */
  function storedNames(): Set<string> {
    const out = new Set<string>();
    const files = import.meta.glob<string>(['./**/*.ts', '!./**/*.test.ts', '!./carried.ts', '!./local-store.ts'], { query: '?raw', import: 'default', eager: true });
    for (const [f, text] of Object.entries(files)) {
      const src = text.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
      for (const [call, arg] of src.matchAll(/\b(?:lsKey|noteKey|loadNote|updateNote|saveNote)(?:<[^(]*>)?\(\s*([^,)]+)/g)) {
        if (/lsKey = \(|function/.test(call) || (f === './scope.ts' && arg.startsWith('name'))) continue;
        const name = /^'([^']+)'$/.exec(arg)?.[1] ?? new RegExp(`const ${arg} = '([^']+)'`).exec(src)?.[1];
        if (!name) throw new Error(`${f} : le nom de « ${call} » ne se lit pas dans le fichier : l’écrire en clair (const NOTE = '…') pour qu’il soit classé dans carried.ts`);
        out.add(name);
      }
      for (const [, name] of src.matchAll(/(?:\$\{(?:NS|ns)\}|intuis-history):([a-z0-9-]+)/g)) out.add(name);
      // a name written straight into the storage would escape the two readings above
      expect(src.match(/\.setItem\(\s*(['"`])(?!\$\{NS\}:)/)?.[0], `${f} : nom écrit en dur dans setItem`).toBeUndefined();
    }
    return out;
  }
  const taken = c.CARRIED.flatMap((i) => i.places.map((p) => p.name)).filter((n) => !n.startsWith('state.'));
  const left = c.LEFT.flatMap((l) => l.names);

  it('ni oublié, ni en double, ni disparu du code', () => {
    const names = storedNames();
    expect(names.size).toBeGreaterThan(40);
    expect([...names].filter((n) => !taken.includes(n) && !left.includes(n)), 'à ranger dans CARRIED ou dans LEFT (carried.ts)').toEqual([]);
    expect([...taken, ...left].filter((n) => !names.has(n)), 'plus écrit nulle part').toEqual([]);
    expect(new Set([...taken, ...left]).size).toBe(taken.length + left.length);
  });

  it('chaque champ de l’état aussi', () => {
    const carried = c.CARRIED.flatMap((i) => i.places.map((p) => p.name)).filter((n) => n.startsWith('state.')).map((n) => n.slice(6));
    expect([...carried, ...Object.keys(c.STATE_LEFT)].sort()).toEqual(Object.keys(app.DEFAULT).sort());
    expect(carried.sort()).toEqual([...app.HOME_FIELDS].sort());
  });
});

describe('#1194 le fichier', () => {
  it('jamais la clé mémorisée, la phrase, le jeton, l’abonnement, ni rien de la démonstration', async () => {
    await filled();
    const SECRET = 'NE-DOIT-PAS-SORTIR';
    for (const n of c.LEFT.flatMap((l) => l.names)) if (n !== 'state') mem.set(`intuis-history:${n}`, JSON.stringify({ endpoint: SECRET, source: SECRET, theme: SECRET }));
    mem.set('intuis-history:sealed-with:data', JSON.stringify({ salt: SECRET, iter: 600_000 }));
    for (const n of ['gh-token', 'passphrase']) mem.set(`intuis-history:${n}`, SECRET); // names the app never writes
    // the demo: its own names, with values the readers would take
    mem.set('intuis-history:budget:demo', '4321');
    mem.set('intuis-history:shutters:demo', '["2001-01-01"]');
    await saveNote('invoices', 'demo', key, [{ ...FEB, amount: 4321 }]);
    await saveNote('postes', 'demo', key, [{ name: SECRET, watts: 10, hours: 1 }]);
    const { text } = await c.makeFile(home, '2026-12-30');
    const { iv, ct, ...clear } = JSON.parse(text);
    expect(clear).toEqual({ format: c.FORMAT }); // nothing else is readable, not even the day
    const content = await openLocal<{ saisies: Record<string, unknown> }>({ iv, ct }, key);
    const all = JSON.stringify(content);
    for (const no of [SECRET, '4321', '2001-01-01', 'phrase fictive']) expect(all).not.toContain(no);
    expect(Object.keys(content.saisies).sort()).toEqual(['acts', 'bill-plan', 'budget', 'budget-scope', 'invoices', 'shutters', 'state.comfortThreshold', 'state.roomGoals', 'tenant', 'wood-draft']);
  });

  it('dans la démonstration : ses saisies seules, et le fichier ne passe pas d’un logement à l’autre', async () => {
    await filled();
    mem.set('intuis-history:insight-votes', '{"2026-01":"up"}');
    app.setState(app.DEFAULT); // what app.ts shows once the demo is opened
    const demo = { source: 'demo', key };
    expect((await c.makeFile(demo, '2026-12-30')).taken).toEqual([]);
    mem.set('intuis-history:budget:demo', '4321');
    const { text } = await c.makeFile(demo, '2026-12-30');
    expect(await c.openFile(text, home)).toEqual({ error: expect.stringContaining('démonstration') });
    expect(await c.openFile((await c.makeFile(home, '2026-12-30')).text, demo)).toEqual({ error: expect.stringContaining('votre logement') });
  });

  it('refusé avec sa raison, sans rien changer : autre phrase, tronqué, trop gros, autre fichier, version à venir', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    const before = kept();
    const refused = async (t: string, h = home) => (await c.openFile(t, h) as { error: string }).error;
    expect(await refused(text, { source: 'data', key: otherKey })).toMatch(/phrase de passe en cours/);
    expect(await refused(text.slice(0, text.length - 40))).toMatch(/incomplet/);
    expect(await refused(text.replace(/"ct":"..../, '"ct":"AAAA'))).toMatch(/abîmé/);
    expect(await refused(' '.repeat(c.MAX_BYTES + 1))).toMatch(/trop gros/);
    expect(await refused(JSON.stringify({ format: 'intuis-history-backup/1', files: {} }))).toMatch(/sauvegarde chiffrée de l’historique/);
    expect(await refused(JSON.stringify({ format: 'intuis-history-saisies/2' }))).toMatch(/plus récente/);
    for (const t of ['', '[]', 'null', '{"a":1}', 'PK\x03']) expect(await refused(t)).toMatch(/pas un fichier de saisies/);
    expect(kept()).toEqual(before);
  });

  it('une saisie d’une version à venir est comptée, pas tue', async () => {
    const text = JSON.stringify({ format: c.FORMAT, ...(await sealLocal({ source: 'data', saisies: { budget: 1800, 'saisie-future': 1, invoices: 'x' } }, key)) });
    const f = await open(text);
    expect([[...f.items.keys()], f.skipped]).toEqual([['budget'], 2]);
  });
});

describe('#1194 reprise sur un autre appareil', () => {
  it('appareil vierge : tout est absent, et se retrouve à l’identique', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    const file = await open(text);
    const { rows, same, onlyHere } = await c.compare(file, home);
    expect([rows.every((r) => r.state === 'new' && r.here === 'rien'), same, onlyHere]).toEqual([true, 0, []]);
    expect(row(rows, 'invoices')?.there).toBe('2 factures');
    const { done, failed, moved } = await c.importRows(rows, home);
    expect([done.length, failed, moved]).toEqual([rows.length, [], []]);
    expect(await loadNote('invoices', 'data', key, validInvoices, [])).toEqual([FEB, APR]);
    expect([budgetPref('data'), planPref('data'), tenant().on, app.state.comfortThreshold, app.state.roomGoals]).toEqual([1800, { monthly: 97, month: 6, count: 11 }, true, 18, { salon: 10 }]);
    expect(await loadNote('wood-draft', 'data', key, (v) => v, null)).toMatchObject({ purchases: [WOOD] });
    // everything is there: nothing to ask any more, and the same file comes out
    expect(await c.compare(file, home)).toEqual({ rows: [], same: rows.length, onlyHere: [] });
    const again = await open((await c.makeFile(home, '2026-12-30')).text);
    expect(again).toEqual(file);
  });

  it('#1241 : un tableau dont seul l’ancien nom d’un disjoncteur diffère n’est pas « différent »', async () => {
    const panel = (was?: string) => ({ boards: [{ name: 'Tableau', rows: [{ breakers: [{ label: 'Four', ...(was ? { was } : {}) }] }] }] });
    await saveNote('panel-draft', 'data', key, panel('Cuisine'));
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    await saveNote('panel-draft', 'data', key, panel());
    const { rows, same } = await c.compare(await open(text), home);
    expect([rows.map((r) => r.item.id), same]).toEqual([[], 1]);
  });

  it('appareil rempli : ce qui diffère est montré et compté, rien n’est écrit avant, seul ce qui est choisi l’est', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    await saveNote('invoices', 'data', key, [FEB]);
    await saveNote('postes', 'data', key, [{ name: 'Box', watts: 10, hours: 24 }]);
    mem.set('intuis-history:shutters', '["2026-01-05","2026-01-07"]');
    mem.set('intuis-history:bill-plan', JSON.stringify({ count: 11, month: 6, monthly: 97 })); // the same, written in another order
    mem.set('intuis-history:budget', '1800'); // the same amount, for the heating only
    const before = kept();
    const r = await c.compare(await open(text), home);
    expect(kept()).toEqual(before);
    expect(row(r.rows, 'invoices')).toMatchObject({ state: 'differs', here: '1 facture', there: '2 factures' });
    expect(row(r.rows, 'shutters')).toMatchObject({ state: 'differs', here: '2 soirs', there: '2 soirs, contenu différent' });
    expect(row(r.rows, 'budget')).toMatchObject({ state: 'differs' });
    expect(row(r.rows, 'bill-plan')).toBeUndefined();
    expect([r.same, r.onlyHere]).toEqual([1, ['Appareils saisis à la main']]);
    await c.importRows([row(r.rows, 'invoices')!], home);
    expect(kept().filter(([k, v]) => new Map(before).get(k) !== v).map(([k]) => k)).toEqual([noteKey('invoices', 'data')]);
    expect(await loadNote('invoices', 'data', key, validInvoices, [])).toEqual([FEB, APR]);
  });

  it('une saisie remplacée l’est entière : la portée du budget absente du fichier ne reste pas', async () => {
    mem.set('intuis-history:budget', '900');
    const { text } = await c.makeFile(home, '2026-12-30');
    device([['intuis-history:budget', '1800'], ['intuis-history:budget-scope', 'home'], ['intuis-history:budget-alert', '2026']]);
    await c.importRows((await c.compare(await open(text), home)).rows, home);
    expect(kept()).toEqual([['intuis-history:budget', '900']]); // and the alert of the old budget starts afresh
  });

  it('écriture refusée au milieu : dite, le reste est écrit, et la comparaison la redemande', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    const file = await open(text);
    const { rows } = await c.compare(file, home);
    refuse = (k) => /invoices|bill-plan|shutters/.test(k);
    const { done, failed } = await c.importRows(rows, home);
    expect([failed, done.length]).toEqual([['Factures', 'Soirs « volets fermés »', 'Mensualités'], rows.length - 3]);
    // the note is shown until the lock, but it is not kept: never « identical »
    expect((await c.compare(file, home)).rows.map((r) => r.item.id)).toEqual(['invoices', 'shutters', 'bill-plan']);
    refuse = () => false;
    expect((await c.importRows((await c.compare(file, home)).rows, home)).done.length).toBe(3);
    expect((await c.compare(file, home)).rows).toEqual([]);
  });

  it('changée dans un autre onglet depuis la comparaison : pas remplacée', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    await saveNote('invoices', 'data', key, [FEB]);
    const { rows } = await c.compare(await open(text), home);
    const MAY = { ...FEB, from: '2026-05-01', to: '2026-05-31' };
    await saveNote('invoices', 'data', key, [FEB, MAY]); // the other tab
    mem.set('intuis-history:budget', '1');
    const { moved, done } = await c.importRows(rows, home);
    expect(moved).toEqual(['Factures', 'Budget annuel']);
    expect(done).toContain('Mensualités');
    expect([await loadNote('invoices', 'data', key, validInvoices, []), budgetPref('data')]).toEqual([[FEB, MAY], 1]);
  });

  it('changée pendant l’écriture même : une saisie en deux réglages n’est pas remplacée à moitié, une note écrite entre-temps reste', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    device([['intuis-history:budget', '900']]);
    await saveNote('invoices', 'data', key, [FEB]);
    const { rows } = await c.compare(await open(text), home);
    mem.set('intuis-history:budget-scope', 'home'); // the other tab: the second of the two
    expect((await c.importRows([row(rows, 'budget')!], home)).moved).toEqual(['Budget annuel']);
    expect(budgetPref('data')).toBe(900);
    const bills = row(rows, 'invoices')!;
    const [p] = bills.item.places;
    const late = JSON.stringify(await sealLocal([FEB, { ...APR, amount: 1 }], key));
    const load: typeof p.load = async (h) => {
      const now = await p.load(h);
      mem.set(noteKey('invoices', 'data'), late); // just after the check, just before the write
      return now;
    };
    expect((await c.importRows([{ ...bills, item: { ...bills.item, places: [{ ...p, load }] } }], home)).moved).toEqual(['Factures']);
    expect(await loadNote('invoices', 'data', key, validInvoices, [])).toEqual([FEB, { ...APR, amount: 1 }]);
  });

  it('une note gardée avec une autre phrase n’est ni emportée en silence, ni remplacée', async () => {
    await saveNote('invoices', 'data', otherKey, [APR]);
    const sealed = mem.get(noteKey('invoices', 'data'));
    expect(await c.makeFile(home, '2026-12-30')).toMatchObject({ taken: [], locked: ['Factures'] });
    device();
    await saveNote('invoices', 'data', key, [FEB]);
    const { text } = await c.makeFile(home, '2026-12-30');
    device([[noteKey('invoices', 'data'), sealed!]]);
    const { rows } = await c.compare(await open(text), home);
    expect(rows[0]).toMatchObject({ state: 'locked' });
    expect(await c.importRows(rows, home)).toEqual({ done: [], failed: [], moved: [] });
    expect(mem.get(noteKey('invoices', 'data'))).toBe(sealed);
  });

  it('verrouillée au milieu : la suite n’est pas écrite', async () => {
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    const { rows } = await c.compare(await open(text), home);
    let n = 0;
    await c.importRows(rows, home, () => n++ < 1);
    expect(kept().map(([k]) => k)).toEqual([noteKey('invoices', 'data')]);
  });
});

describe('#1194 un fichier d’avant un changement de clé', () => {
  const NEW = { salt: btoa('autre-sel-fictif'), iter: 600_000 };
  const PHRASE = 'phrase fictive';
  const asking = async (text: string, h: typeof home) => {
    const f = await c.openFile(text, h);
    if (!('derivation' in f)) throw new Error(`pas de phrase demandée : ${JSON.stringify(f)}`);
    return f;
  };
  /** Made on the old address, then the key changed: `text`, and the home as opened now. */
  async function rekeyed(phraseNow = PHRASE) {
    device();
    await filled();
    recordSealParams('data', INFO, key);
    const { text } = await c.makeFile(home, '2026-12-30');
    device();
    const now = await deriveKey(phraseNow, NEW);
    recordSealParams('data', NEW, now);
    return { text, now: { source: 'data', key: now } };
  }

  it('même phrase, autre sel : la phrase est demandée, le fichier s’ouvre, et ce qui est repris est chiffré avec la clé en cours', async () => {
    const { text, now } = await rekeyed();
    expect(JSON.parse(text).keyinfo).toEqual(INFO); // public, as data/keyinfo.json
    const before = kept();
    const ask = await asking(text, now);
    expect(ask.derivation).toEqual(INFO);
    expect(await c.openWithPhrase(ask, 'pas la bonne', now)).toBeNull();
    const file = await c.openWithPhrase(ask, PHRASE, now);
    if (!file || 'error' in file) throw new Error('le fichier ne s’ouvre pas');
    expect(kept()).toEqual(before);
    await c.importRows((await c.compare(file, now)).rows, now);
    expect(await loadNote('invoices', 'data', now.key, validInvoices, [])).toEqual([FEB, APR]);
    expect([...mem].flat().join()).not.toContain(PHRASE);
  });

  it('autre phrase depuis, ou dérivation passée à Argon2id : la phrase d’alors l’ouvre', async () => {
    const { text, now } = await rekeyed('phrase d’aujourd’hui');
    const ask = await asking(text, now);
    expect(await c.openWithPhrase(ask, 'phrase d’aujourd’hui', now)).toBeNull();
    expect(await c.openWithPhrase(ask, PHRASE, now)).toMatchObject({ skipped: 0 });
    const info = vector.keyinfo as Parameters<typeof deriveKey>[1];
    const argon = await deriveKey(vector.passphrase, info);
    mem.set('intuis-history:budget', '900');
    recordSealParams('data', info, argon);
    const old = await c.makeFile({ source: 'data', key: argon }, '2026-12-30');
    recordSealParams('data', NEW, now.key);
    expect(await c.openWithPhrase(await asking(old.text, now), vector.passphrase, now)).toMatchObject({ skipped: 0 });
  });

  it('la clé d’un onglet resté ouvert garde sa dérivation, même si un autre onglet a ouvert la nouvelle', async () => {
    device();
    recordSealParams('data', INFO, key);
    recordSealParams('data', NEW, await deriveKey(PHRASE, NEW)); // the other tab
    mem.set('intuis-history:budget', '900');
    expect(JSON.parse((await c.makeFile(home, '2026-12-30')).text).keyinfo).toEqual(INFO);
  });

  it('fait avec la clé en cours et pourtant illisible : abîmé, aucune phrase demandée', async () => {
    recordSealParams('data', INFO, key);
    await filled();
    const { text } = await c.makeFile(home, '2026-12-30');
    expect(await c.openFile(text.replace(/"ct":"..../, '"ct":"AAAA'), home)).toEqual({ error: expect.stringContaining('abîmé') });
  });

  it('dérivation démesurée, trop faible ou d’une autre forme : refusée avant toute phrase', async () => {
    const { text, now } = await rekeyed();
    const salt = INFO.salt;
    const argon = { v: 2, kdf: 'Argon2id', salt, m: 65536, t: 2, p: 1 };
    expect((await asking(JSON.stringify({ ...JSON.parse(text), keyinfo: argon }), now)).derivation).toEqual(argon);
    const bad = [{ salt, iter: 2_000_001 }, { salt, iter: 1e12 }, { salt, iter: 1000 }, { salt, iter: '600000' }, { ...argon, m: 4_194_304 }, { ...argon, t: 1000 }, { ...argon, p: 64 }, { ...argon, v: 3 }, { ...argon, kdf: 'scrypt' }, { salt: 'AAAA', iter: 600_000 }, { salt: 'A'.repeat(4_000_000), iter: 600_000 }, { salt: '!!', iter: 600_000 }, null, [], 'x'];
    for (const keyinfo of bad) expect(await c.openFile(JSON.stringify({ ...JSON.parse(text), keyinfo }), now), JSON.stringify(keyinfo)?.slice(0, 80)).toEqual({ error: expect.stringContaining('abîmé') });
  });
});

describe('#1194 ce que le foyer a déjà', () => {
  const HOURS = Object.fromEntries(Array.from({ length: 365 }, (_, i) => [new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(5, 10), Array(24).fill(100)]));
  const ROOF = { name: 'Abri', azimuth: 180, tilt: 30, kwc: 3, loss: 14 };
  const HOME = { v: 1, lat: 45.76, lon: 4.84, precision: 2, commune: 'Ville-Exemple', roofs: [ROOF] };
  const PLACE = { commune: 'Ville-Exemple', lat: '45,76', lon: '4.84', precision: '2', roofs: [{ name: 'Abri', azimuth: '180', tilt: '30', kwc: '3', loss: '14' }] };
  const PLAN = { levels: [{ id: 'rdc', rooms: [{ id: 'p1', name: 'Salon', x: 0, y: 0, w: 2, h: 2 }], devices: [] }] };
  const PANEL = { boards: [{ name: 'Maison', rows: [{ rcd: 'A', breakers: [{ label: 'Four', amps: 16, use: 'autre', room: '', off: false }] }] }] };
  const COLD = { threshold: 14, days: 1, rooms: ['r1'] };
  const STOPPED = [{ room: 'r1', from: '2026-01-01', reason: 'poele', label: '' }];
  const CONTRACT = [{ from: '2025-01-01', offer: 'edf-trv-hphc', kva: 9 }];
  const META = { wood: { purchases: [WOOD] }, floor_plan: PLAN, electric_panel: PANEL, cold_alert: COLD, stopped_rooms: STOPPED, contract: CONTRACT };
  const LABELS = ['Contrat', 'Bois', 'Plan', 'Tableau', 'Localisation', 'Pièces arrêtées', 'Alerte froid'];
  const short = (labels: string[]) => labels.map((l) => LABELS.find((x) => l.startsWith(x)) ?? l);
  async function drafts(o: { wood?: object; plan?: object; panel?: object; place?: object; cold?: object; stopped?: object; contract?: typeof CONTRACT } = {}) {
    await saveNote('wood-draft', 'data', key, o.wood ?? META.wood);
    await saveNote('plan-draft', 'data', key, o.plan ?? PLAN);
    await saveNote('panel-draft', 'data', key, o.panel ?? PANEL);
    await saveNote('location-draft', 'data', key, o.place ?? PLACE);
    mem.set('intuis-history:cold-draft', JSON.stringify(o.cold ?? COLD));
    mem.set('intuis-history:stopped-draft', JSON.stringify(o.stopped ?? STOPPED));
    app.keepState({ contracts: o.contract ?? CONTRACT });
  }
  const located = () => (solarDoc = async () => ({ source: 'pvgis', year: 2023, database: 'X', fetched: '2026-11-10', location: HOME, roofs: [{ name: 'Abri', kwc: 3, hours: HOURS }] }));
  const file = async () => (await c.makeFile(home, '2026-12-30')).text;

  it('identique à la version du foyer (déjà envoyé) : pas emporté ; sans version du foyer, tout l’est', async () => {
    household({});
    await drafts();
    expect(short((await c.makeFile(home, '2026-12-30')).taken)).toEqual(LABELS);
    device();
    household(META);
    located();
    await drafts();
    expect((await c.makeFile(home, '2026-12-30')).taken).toEqual([]);
    app.keepState({ contractLocalEdit: true, priceMode: 'manual' }); // the same contract, but for typed prices: it counts
    expect((await c.makeFile(home, '2026-12-30')).taken).toEqual(['Contrat', 'Prix saisis']);
  });

  it('vide sans version du foyer : rien ; vide alors que le foyer en a une : un choix, emporté', async () => {
    const none = { wood: { purchases: [] }, plan: { levels: [{ id: 'rdc', rooms: [], devices: [] }] }, cold: { ...COLD, rooms: [] }, stopped: [], place: { commune: '', lat: '', lon: '', precision: '2', roofs: [] } };
    household({});
    await drafts({ ...none, plan: (await import('./floorplan')).emptyPlan() });
    expect(short((await c.makeFile(home, '2026-12-30')).taken)).toEqual(['Contrat', 'Tableau']);
    device();
    household(META);
    await drafts(none);
    expect(short((await c.makeFile(home, '2026-12-30')).taken)).toEqual(['Bois', 'Plan', 'Pièces arrêtées', 'Alerte froid']);
  });

  it('à l’arrivée, le foyer a avancé : demandé, jamais activé d’office ; le même : rien à demander', async () => {
    household({});
    await drafts();
    const text = await file();
    device();
    household({ ...META, wood: { purchases: [WOOD, { ...WOOD, day: '2026-02-10' }] }, cold_alert: { ...COLD, threshold: 16 }, contract: [{ ...CONTRACT[0], kva: 6 }] });
    solarDoc = () => Promise.reject(new Error('hors ligne')); // one is there, unread
    const r = await c.compare(await open(text), home);
    expect(r.rows.map((x) => [short([x.item.label])[0], x.state, x.here])).toEqual(['Contrat', 'Bois', 'Localisation', 'Alerte froid'].map((l) => [l, 'differs', 'la version du foyer']));
    expect([r.same, r.onlyHere]).toEqual([3, []]);
    device();
    household(META);
    located();
    mem.set('intuis-history:cold-draft', JSON.stringify({ ...COLD, threshold: 18 })); // begun here: kept, not replaced by the household's
    const same = await c.compare(await open(text), home);
    expect([same.rows, same.same, short(same.onlyHere)]).toEqual([[], 6, ['Alerte froid']]);
  });

  it('un changement au-delà des limites n’est pas dans le fichier : il est nommé, jusqu’à ce qu’il soit gardé', async () => {
    const { setPanelDraft } = await import('./views/panel-state');
    const { MAX_BREAKERS } = await import('./panel');
    const one = PANEL.boards[0].rows[0].breakers[0] as import('./panel').Breaker;
    const panel = (n: number, more: string[] = []) => ({ boards: [{ name: 'Maison', rows: [{ rcd: 'A' as const, breakers: [one, ...Array.from({ length: n - 1 }, (_, i) => ({ ...one, label: `c${i}` })), ...more.map((label) => ({ ...one, label }))] }] }] });
    household({ electric_panel: PANEL });
    await saveNote('panel-draft', 'data', key, panel(MAX_BREAKERS)); // the other tab
    await setPanelDraft(panel(1, ['Cave']), panel(1));
    const made = await c.makeFile(home, '2026-12-30');
    expect([short(made.taken), made.unkept]).toEqual([['Tableau'], ['Tableau électrique']]);
    const file = await open(made.text);
    expect(JSON.stringify([...file.items])).not.toContain('Cave');
    await saveNote('panel-draft', 'data', key, panel(2));
    await setPanelDraft(panel(1, ['Cave']), panel(1));
    expect((await c.makeFile(home, '2026-12-30')).unkept).toEqual([]);
  });

  it('une localisation reprise se montre, au lieu d’attendre un « Annuler » qui l’effacerait', async () => {
    const { locationDraft, mountLocation } = await import('./views/location');
    household({});
    await drafts();
    const text = await file();
    device();
    household({});
    const card = { isConnected: true, innerHTML: '', removeAttribute: () => {}, querySelector: () => null, querySelectorAll: () => [] };
    const draw = () => mountLocation(card as unknown as HTMLElement, () => '');
    draw();
    await vi.waitFor(() => expect(card.innerHTML).toContain('loc-edit')); // read once: no draft
    await new Promise((r) => setTimeout(r, 20));
    await c.importRows((await c.compare(await open(text), home)).rows, home);
    app.dataImported();
    app.dropMovedNotes(); // main.ts, as the page is drawn again
    draw();
    await vi.waitFor(() => expect(locationDraft()?.commune).toBe('Ville-Exemple'));
    expect(card.innerHTML).toContain('value="Ville-Exemple"');
  });
});

describe('#1194 lu en partie, ou vide', () => {
  const sealed = async (saisies: object) => open(JSON.stringify({ format: c.FORMAT, ...(await sealLocal({ source: 'data', saisies }, key)) }));
  const lost = (f: Awaited<ReturnType<typeof open>>) => [[...f.items.keys()], f.skipped, [...f.partial]];

  it('trois factures dont deux illisibles : dit, avec le compte', async () => {
    const f = await sealed({ invoices: [FEB, { ...APR, amount: 'x' }, null], acts: [{ id: 'g1', day: '2026-01-10', kind: 'nouvelle-nature', note: '', seen: false }], budget: 900 });
    expect(lost(f)).toEqual([['invoices', 'acts', 'budget'], 0, [['invoices', '1 sur 3'], ['acts', '']]]);
    const { rows } = await c.compare(f, home);
    expect([row(rows, 'invoices')?.there, row(rows, 'acts')?.there, row(rows, 'budget')?.there]).toEqual(['1 facture (1 sur 3, le reste est illisible)', '1 geste (lu en partie)', 'renseigné']);
  });

  it('un brouillon dont rien ne se lit n’est pas « aucun achat »', async () => {
    expect(lost(await sealed({ 'wood-draft': { purchases: [{ day: 'x' }] }, 'stopped-draft': 'x' }))).toEqual([[], 2, []]);
  });

  it('un contrat sans période, une portée sans budget : ni emportés, ni proposés', async () => {
    app.keepState({ contractLocalEdit: true });
    mem.set('intuis-history:budget-scope', 'home');
    expect((await c.makeFile(home, '2026-12-30')).taken).toEqual([]);
    expect(lost(await sealed({ 'state.contractLocalEdit': true, 'budget-scope': 'home' }))).toEqual([[], 0, []]);
  });
});
