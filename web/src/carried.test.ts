// S-1.33 (#1194): the file of typed data. Every name the app stores is on one of the two lists (taken
// along, or left on the device); what must never leave does not; a refused file and a refusal change
// nothing; two devices with the same key show the same things after the import.
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const app = await import('./app');
const c = await import('./carried');
const { deriveKey, openLocal, sealLocal } = await import('./crypto');
const { forgetUnsaved, loadNote, noteKey, saveNote } = await import('./local-store');
const { validInvoices } = await import('./invoice');
const { budgetPref, planPref } = await import('./money');
const { tenant } = await import('./tenant');

const INFO = { salt: btoa('sel-fictif-1234!'), iter: 600_000 };
const key = await deriveKey('phrase fictive', INFO);
const otherKey = await deriveKey('ancienne phrase', INFO);
const home = { source: 'data', key };
const FEB = { from: '2026-01-01', to: '2026-02-28', amount: 200, kwh: 900, subscription: true, estimated: false };
const APR = { from: '2026-03-01', to: '2026-04-30', amount: 150, kwh: null, subscription: true, estimated: false };

/** A device as it is after a reload: what is in memory is forgotten, `stored` is what it keeps. */
function device(stored: [string, string][] = []) {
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
  await saveNote('wood-draft', 'data', key, { purchases: [] });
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
    // an empty draft is a choice (« no wood »), not nothing
    expect(await loadNote('wood-draft', 'data', key, (v) => v, null)).toMatchObject({ purchases: [] });
    // everything is there: nothing to ask any more, and the same file comes out
    expect(await c.compare(file, home)).toEqual({ rows: [], same: rows.length, onlyHere: [] });
    const again = await open((await c.makeFile(home, '2026-12-30')).text);
    expect(again).toEqual(file);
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
