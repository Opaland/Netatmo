// #253: app.ts, the state and the dataset shown. Default state, migration of what older
// versions saved (v1.0 single price, v1.4 `household`, unscoped names #229), the state fixed
// against a new dataset (years, rooms, pinned room, shared contract), the household view
// (S-12.2, display only) and the dataset hooks (#232 #255). Each test loads a fresh module
// against an in-memory localStorage, as the page would at start-up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from './data';
import type { ContractPeriod } from './offers';

function fakeStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

/** A fresh app.ts, as at page load: `saved` in localStorage, the page served under `path`. */
async function boot(saved: Record<string, string> = {}, path = '/') {
  vi.resetModules();
  const storage = fakeStorage(saved);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('document', { baseURI: `https://exemple.github.io${path}`, getElementById: () => null, addEventListener: () => {} });
  const app = await import('./app');
  return { app, storage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const room = (id: string, name: string, category: 'heating' | 'water_heater' | 'ignore' = 'heating') => ({ id, name, category, module_types: ['NMH'] });

function dataset(o: { years?: number[]; contract?: ContractPeriod[]; weather?: boolean } = {}): Dataset {
  const years = o.years ?? [2023, 2024, 2025, 2026];
  const rooms = [room('s', 'Salon'), room('c1', 'Chambre parentale'), room('c2', 'Chambre enfant'), room('w', 'Chauffe-eau', 'water_heater'), room('g', 'Garage', 'ignore'), room('v', 'Véranda')];
  const records = years.flatMap((y) =>
    ['s', 'c1', 'c2', 'w', 'g'].map((r) => ({ day: `${y}-01-15`, room: r, cat: r === 'w' ? 'water_heater' : 'heating', kwh: 2 })),
  ) as Dataset['records'];
  return {
    source: 'data',
    key: {} as CryptoKey,
    meta: {
      home: { id: 'h', name: 'Maison', timezone: 'Europe/Paris' },
      rooms,
      years,
      first_day: `${years[0]}-01-15`,
      last_day: `${years[years.length - 1]}-01-15`,
      updated: '',
      contract: o.contract,
    },
    records,
    tariffs: new Map(),
    temps: new Map(),
    weather: o.weather ? ({} as Dataset['weather']) : null,
    indoor: new Map(),
    linky: new Map(),
    insights: null,
    estimated: new Set(),
    coverage: null,
    trve: [],
    offers: new Map(),
    pmax: new Map(),
    tempo: { rows: [], days: new Map() },
    station: null,
  } as Dataset;
}

describe('default state and what older versions saved', () => {
  it('nothing saved: the defaults, real per-room figures (household view off)', async () => {
    const { app } = await boot();
    expect(app.state).toEqual(app.DEFAULT);
    expect(app.state.groupBedrooms).toBe(false);
    expect(app.state.view).toBe('accueil');
    expect(app.state.prices).toEqual({ base: null, t1: null, t2: null, sub: null });
  });

  it('v1.0 single price becomes the base price; v1.4 `household: true` is dropped', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ price: 0.21, household: true, view: 'compare' }) });
    expect(app.state.prices).toEqual({ base: 0.21, t1: null, t2: null, sub: null });
    expect(app.state.view).toBe('historique'); // v1.6 (#308): the v1.5 view is mapped to its page
    expect(app.state.groupBedrooms).toBe(false);
    expect('household' in app.state).toBe(false);
    expect('price' in app.state).toBe(false);
  });

  it('v1.6 (#308, #309): every v1.5 view reopens its page, the other settings are kept as saved', async () => {
    const saved = { view: 'analyse', simple: true, pinnedRoom: 'r1', lockAfter: 60, comfortThreshold: 18, priceMode: 'manual', prices: { base: 0.25 }, groupBedrooms: true };
    const { app } = await boot({ 'intuis-history:state': JSON.stringify(saved) });
    expect(app.state.view).toBe('historique');
    expect(app.state.theme).toBe('system');
    for (const k of ['simple', 'pinnedRoom', 'lockAfter', 'comfortThreshold', 'priceMode', 'groupBedrooms'] as const) expect(app.state[k]).toEqual(saved[k]);
    expect(app.state.prices.base).toBe(0.25);
    for (const [old, page] of Object.entries(app.LEGACY_VIEWS)) {
      const { app: again } = await boot({ 'intuis-history:state': JSON.stringify({ view: old }) });
      expect(again.state.view).toBe(page);
    }
  });

  it('partial prices are completed, new fields take their default', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ prices: { t1: 0.3 }, lockAfter: 0 }) });
    expect(app.state.prices).toEqual({ base: null, t1: 0.3, t2: null, sub: null });
    expect(app.state.lockAfter).toBe(0);
    expect(app.state.comfortThreshold).toBe(19);
    expect(app.state.roomModuleMap).toEqual({});
  });

  it('a corrupted saved state falls back to the defaults', async () => {
    const { app } = await boot({ 'intuis-history:state': '{pas du json' });
    expect(app.state).toEqual(app.DEFAULT);
  });

  it('#229: under /Netatmo/ the state moves to the scoped name and is saved there', async () => {
    const { app, storage } = await boot({ 'intuis-history:state': JSON.stringify({ view: 'rooms', simple: true }) }, '/Netatmo/');
    expect(app.state.view).toBe('pieces');
    expect(app.state.simple).toBe(true);
    expect(storage.getItem('intuis-history:state')).toBeNull();
    const render = vi.fn();
    app.setRenderer(render);
    app.setState({ view: 'analyse' });
    expect(render).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem('intuis-history@Netatmo:state')!).view).toBe('analyse');
  });

  it('storage unavailable: setState still applies and re-renders', async () => {
    const { app, storage } = await boot();
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    const render = vi.fn();
    app.setRenderer(render);
    app.setState({ cat: 'heating' });
    expect(app.state.cat).toBe('heating');
    expect(render).toHaveBeenCalled();
    expect(app.stateKept).toBe(false); // said in ⚙ Paramètres
    storage.setItem = () => {};
    app.setState({ cat: 'all' });
    expect(app.stateKept).toBe(true);
  });
});

it('un réglage de l’appareil refusé à la seconde écriture est retenté au changement suivant, l’avertissement reste jusque-là', async () => {
  const { app, storage } = await boot();
  const write = storage.setItem;
  let refuse = true;
  storage.setItem = (k, v) => {
    if (refuse && k.endsWith(':device')) throw new Error('QuotaExceededError');
    write(k, v);
  };
  app.setState({ lockAfter: 60 });
  app.setState({ view: 'pieces' });
  expect(app.stateKept).toBe(false); // still not written
  refuse = false;
  app.setState({ view: 'accueil' });
  expect([app.stateKept, app.loadState().lockAfter]).toEqual([true, 60]);
  expect(JSON.parse(storage.getItem('intuis-history:device')!)).toEqual({ lockAfter: 60 });
});

describe('#855 contracts saved on this device, read back period by period', () => {
  const valid = { from: '2023-01-01', offer: 'edf-trv-hphc', kva: 9 };
  const unknown = { from: '2025-01-01', offer: 'inconnue', kva: 9 };

  it('an unknown offer (renamed in OFFERS) drops that period only, the valid ones are kept', async () => {
    const { app } = await boot();
    expect(app.parseState({ contracts: [valid, unknown] }).contracts).toEqual([valid]);
    expect(app.parseState({ contracts: [unknown, { from: '2024-13', offer: 'edf-trv-base', kva: 9 }, null, valid, { ...valid, from: '2022-06-01', kva: 10 }] }).contracts).toEqual([valid]);
  });

  it('a list empty or with no valid period: no local contract, as before (the default, an empty list)', async () => {
    const { app } = await boot();
    expect(app.DEFAULT.contracts).toEqual([]);
    expect(app.parseState({ contracts: [] }).contracts).toEqual([]);
    expect(app.parseState({ contracts: [unknown, { ...valid, kva: 10 }] }).contracts).toEqual([]);
    expect(app.parseState({ contracts: 'x' }).contracts).toEqual([]);
  });

  it('the valid periods kept are sorted, as the shared contract is', async () => {
    const { app } = await boot();
    const later = { from: '2025-06-01', offer: 'edf-trv-base', kva: 12 };
    expect(app.parseState({ contracts: [later, unknown, valid] }).contracts).toEqual([valid, later]);
  });
});

describe('state fixed against a newly opened dataset', () => {
  it('years, rooms and choices that no longer exist are reset', async () => {
    const saved = { compareYears: [2019, 2024], roomsYear: 2018, analyseYear: 2019, reportYear: 2019, period: '2019', climate: true, pinnedRoom: 'gone', focusRoom: 'g', tempRoom: 's', rooms: ['s', 'gone', 'v'] };
    const { app } = await boot({ 'intuis-history:state': JSON.stringify(saved) });
    app.setDataset(dataset());
    expect(app.state.compareYears).toEqual([2024, 2025, 2026]);
    expect(app.state.roomsYear).toBe(2026);
    expect(app.state.analyseYear).toBe(2026);
    expect(app.state.reportYear).toBe(2025); // the last complete year
    expect(app.state.period).toBe('12m');
    expect(app.state.climate).toBe(false); // no weather in this dataset
    expect(app.state.pinnedRoom).toBeNull();
    expect(app.state.focusRoom).toBeNull(); // ignored room
    expect(app.state.tempRoom).toBe('s');
    expect(app.state.rooms).toEqual(['s']); // « v » has no record, « gone » does not exist
  });

  it('active rooms: neither ignored nor without data', async () => {
    const { app } = await boot();
    app.setDataset(dataset());
    expect(app.activeRooms().map((r) => r.id)).toEqual(['s', 'c1', 'c2', 'w']);
  });

  it('valid choices are kept; a single year is both the report and analysis year', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ compareYears: [2025], period: '2025', rooms: ['c1', 'c2'] }) });
    app.setDataset(dataset({ years: [2025], weather: true }));
    expect(app.state.compareYears).toEqual([2025]);
    expect(app.state.period).toBe('2025');
    expect(app.state.reportYear).toBe(2025);
    expect(app.state.rooms).toEqual(['c1', 'c2']);
  });

  it('#1076: the report opens on the last year once its data reaches 31/12, else on the year before', async () => {
    const open = async (lastDay: string) => {
      const { app } = await boot();
      const d = dataset({ years: [2025, 2026] });
      d.meta.last_day = lastDay;
      app.setDataset(d);
      return app.state.reportYear;
    };
    expect(await open('2026-12-31')).toBe(2026);
    expect(await open('2026-12-30')).toBe(2025);
  });

  it('every filtered room gone: back to all rooms', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ rooms: ['gone'] }) });
    app.setDataset(dataset());
    expect(app.state.rooms).toBeNull();
  });

  it('S-12.1: a local edit is dropped once the shared contract caught up with it', async () => {
    const contract = [{ from: '2023-01-01', offer: 'edf-trv-hphc', kva: 9 }];
    const caughtUp = { contractLocalEdit: true, priceMode: 'trve', contracts: contract };
    let { app } = await boot({ 'intuis-history:state': JSON.stringify(caughtUp) });
    app.setDataset(dataset({ contract }));
    expect(app.state.contractLocalEdit).toBe(false);

    ({ app } = await boot({ 'intuis-history:state': JSON.stringify({ ...caughtUp, contracts: [{ ...contract[0], kva: 12 }] }) }));
    app.setDataset(dataset({ contract }));
    expect(app.state.contractLocalEdit).toBe(true); // still different from the shared one

    ({ app } = await boot({ 'intuis-history:state': JSON.stringify({ ...caughtUp, contracts: [{ ...contract[0], kva: 12 }] }) }));
    app.setDataset(dataset()); // no shared contract any more
    expect(app.state.contractLocalEdit).toBe(false);
  });
});

describe('S-12.2 household view (opt-in, display only)', () => {
  it('#1196: a module with a neutral name linked to a bedroom joins « Chambres », its humidity and CO₂ with it', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ groupBedrooms: true, roomModuleMap: { c1: 'm9', s: 'm1' } }) });
    const day = '2026-01-15';
    const night = { n: 9, co2_max: 1500, h_co2_1000: 5, h_co2_1400: 2, h_co2_1500: 0 };
    app.setDataset({
      ...dataset(),
      station: {
        modules: { m1: { name: 'Module 1', type: 'NAMain', indoor: true }, m9: { name: 'Module 9', type: 'NAModule4', indoor: true } },
        daily: { m1: { [day]: [19, 21, 20, 50, 600] }, m9: { [day]: [17, 19, 18, 75, 900] } },
        hours: { m9: { [day]: { n: 24, humid: 24 } } },
        nightly: { m9: { [day]: night } },
      },
    });
    const st = () => app.ds!.station!;
    expect(Object.values(st().modules).map((m) => m.name)).toEqual(['Module 1', 'Chambres']);
    for (const doc of [st().daily, st().hours!, st().nightly!]) expect(doc).not.toHaveProperty('m9');
    expect(st().nightly!.__bedrooms__[day]).toEqual(night);
    app.revealBedrooms(true); // the detail, on demand
    expect(st().modules.m9.name).toBe('Module 9');
  });

  it('merges the bedrooms, translates the room choices, and gives the detail back', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ rooms: ['s', 'c1'], pinnedRoom: 'c1' }) });
    app.setRenderer(() => {});
    const raw = dataset();
    app.setDataset(raw);
    expect(app.householdStatus()).toEqual({ active: false, bedrooms: 2, revealed: false, enabled: false });
    expect(app.ds).toBe(raw);

    app.setHousehold(true);
    expect(app.state.groupBedrooms).toBe(true);
    expect(app.householdStatus().active).toBe(true);
    expect(app.activeRooms().map((r) => r.id)).toEqual(['s', '__bedrooms__', 'w']);
    expect(app.state.rooms).toEqual(['s', '__bedrooms__']);
    expect(app.state.pinnedRoom).toBe('__bedrooms__');
    expect(app.rawDataset()).toBe(raw);
    const total = (d: Dataset) => d.records.reduce((s, r) => s + r.kwh, 0);
    expect(total(app.ds!)).toBe(total(raw));

    // « Afficher le détail des chambres »: every bedroom again, until the next lock
    app.revealBedrooms(true);
    expect(app.ds).toBe(raw);
    expect(app.householdStatus()).toMatchObject({ active: false, revealed: true, enabled: true });
    expect(app.state.rooms).toEqual(['s', 'c1', 'c2']);
    expect(app.state.pinnedRoom).toBeNull(); // « Chambres » is not one room any more

    app.setDataset(null); // lock
    expect(app.ds).toBeNull();
    app.setDataset(raw);
    expect(app.householdStatus()).toMatchObject({ active: true, revealed: false });
  });

  it('turned off: the real rooms again', async () => {
    const { app } = await boot({ 'intuis-history:state': JSON.stringify({ groupBedrooms: true }) });
    app.setRenderer(() => {});
    app.setDataset(dataset());
    expect(app.householdStatus().active).toBe(true);
    app.setHousehold(false);
    expect(app.householdStatus().active).toBe(false);
    expect(app.activeRooms().map((r) => r.id)).toContain('c1');
  });
});

describe('dataset hooks (#232, #255)', () => {
  it('view hooks on every change, open hooks once per decrypted dataset, lock hooks on lock', async () => {
    const { app } = await boot();
    app.setRenderer(() => {});
    const seen: string[] = [];
    app.onDatasetLoaded(() => seen.push('view'));
    app.onDatasetOpened(() => seen.push('open'));
    app.onLock(() => seen.push('lock'));
    const d = dataset();
    app.setDataset(d);
    expect(seen).toEqual(['view', 'open']);
    seen.length = 0;
    app.setHousehold(true); // display only: nothing is opened again
    app.revealBedrooms(true);
    app.setDataset(d); // same dataset installed again
    expect(seen).toEqual(['view', 'view', 'view']);
    seen.length = 0;
    app.setDataset(null);
    expect(seen).toEqual(['view', 'lock']);
  });

  it('datasetDoc: one load per dataset shown, forgotten when it changes', async () => {
    const { app } = await boot();
    app.setRenderer(() => {});
    const load = vi.fn(async (d: Dataset) => d.meta.years.length);
    const doc = app.datasetDoc(load);
    const a = dataset();
    app.setDataset(a);
    doc.get(app.ds);
    await Promise.resolve();
    await Promise.resolve();
    expect(doc.get(app.ds)).toBe(4);
    expect(load).toHaveBeenCalledTimes(1);
    app.setDataset(dataset({ years: [2026] }));
    expect(doc.status(app.ds)).toBe('idle');
    doc.get(app.ds);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

it('une note que l’appareil n’a pas pu écrire est oubliée au verrouillage, pas avant', async () => {
  const { app } = await boot();
  const { noteKey, noteKept, settleUnsaved } = await import('./local-store');
  app.setDataset(dataset());
  settleUnsaved(noteKey('invoices', 'data'), () => [], false);
  app.setDataset(dataset()); // new data read in place
  expect(noteKept('invoices', 'data')).toBe(false);
  app.setDataset(null);
  expect(noteKept('invoices', 'data')).toBe(true);
});

describe('la démo a ses propres réglages (#1163)', () => {
  const KEY = 'intuis-history:state';
  const mine: ContractPeriod[] = [{ from: '2024-01-01', offer: 'edf-trv-base', kva: 9 }];
  /** What a real home typed before this version, in the one key of then. */
  const home = { contracts: mine, simple: true, pinnedRoom: 's', cat: 'heating', groupBedrooms: true, prices: { base: 0.21, t1: null, t2: null, sub: null }, theme: 'dark', lockAfter: 60, showTables: true };
  const demo = () => ({ ...dataset(), source: 'demo' }) as Dataset;

  it('un réglage du vrai logement ne se lit pas dans la démo, et s’y retrouve intact après elle', async () => {
    const { app, storage } = await boot({ [KEY]: JSON.stringify(home) });
    app.setDataset(dataset());
    expect(app.state).toMatchObject(home);
    app.setDataset(null);
    app.setDataset(demo());
    expect(app.state).toMatchObject({ contracts: [], simple: false, pinnedRoom: null, cat: 'all', groupBedrooms: false, prices: { base: null } });
    app.setState({ contracts: [{ ...mine[0], kva: 12 }], contractLocalEdit: false, simple: false, pinnedRoom: 'c2', view: 'pieces' });
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(home); // not a byte of it
    app.setDataset(null);
    app.setState({ rooms: ['s'] }); // a late answer of the demo, once locked
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(home);
    app.setDataset(dataset());
    expect(app.state).toMatchObject(home);
    app.setDataset(demo());
    expect(app.state).toMatchObject({ contracts: [{ ...mine[0], kva: 12 }], pinnedRoom: 'c2' });
  });

  it('les réglages de l’appareil sont communs : thème, verrouillage, tableaux, graphiques', async () => {
    const { app, storage } = await boot({ [KEY]: JSON.stringify(home) });
    expect(app.state).toMatchObject({ theme: 'dark', lockAfter: 60 }); // locked: the theme is already there
    app.setDataset(demo());
    expect(app.state).toMatchObject({ theme: 'dark', lockAfter: 60, showTables: true });
    app.setState({ theme: 'light', lockAfter: 5 });
    expect(app.loadState()).toMatchObject({ theme: 'light', lockAfter: 5, showTables: true, contracts: mine });
    app.setDataset(dataset());
    expect(app.state).toMatchObject({ theme: 'light', lockAfter: 5, contracts: mine });
    expect(JSON.parse(storage.getItem('intuis-history:device')!)).toEqual({ theme: 'light', lockAfter: 5 });
  });

  it('essayer la démo n’est pas avoir utilisé l’appli : le premier lancement reste à voir', async () => {
    const { app, storage } = await boot();
    const { needsOnboarding } = await import('./onboarding');
    app.setDataset(demo());
    app.setState({ theme: 'dark', view: 'pieces' });
    expect(storage.getItem(KEY)).toBeNull();
    expect(needsOnboarding(false)).toBe(true);
  });

  it('deux onglets : la démo dans l’un n’efface pas ce que l’autre vient d’écrire', async () => {
    const { app, storage } = await boot();
    app.setDataset(demo());
    storage.setItem(KEY, JSON.stringify(home)); // the other tab, on the real home
    app.setState({ view: 'pieces' });
    app.setDataset(dataset());
    expect(app.state).toMatchObject({ contracts: mine, simple: true, pinnedRoom: 's' });
  });

  it('le profil locataire aussi', async () => {
    const lease = { on: true, leaseFrom: '2025-01-01', leaseTo: null };
    const { app, storage } = await boot({ 'intuis-history:tenant': JSON.stringify(lease) });
    const { setTenant, tenant } = await import('./tenant');
    expect(tenant()).toEqual(lease);
    app.setDataset(demo());
    expect(tenant().on).toBe(false);
    setTenant({ on: true, leaseFrom: '2026-02-02' });
    setTenant({ on: false });
    app.setDataset(null);
    app.setDataset(dataset());
    expect(tenant()).toEqual(lease);
    expect(JSON.parse(storage.getItem('intuis-history:tenant')!)).toEqual(lease);
  });
});

describe('deux onglets du même logement', () => {
  const KEY = 'intuis-history:state';
  const mine: ContractPeriod[] = [{ from: '2024-01-01', offer: 'edf-trv-base', kva: 12 }];
  /** This tab, then the other one writing `patch` in the shared storage; `tell` gives the browser's event. */
  async function two() {
    const heard: ((e: unknown) => void)[] = [];
    vi.stubGlobal('window', { addEventListener: (t: string, fn: (e: unknown) => void) => t === 'storage' && heard.push(fn) });
    const { app, storage } = await boot();
    const tell = (key: string) => heard.forEach((fn) => fn({ key }));
    app.setDataset(dataset());
    app.setState({ view: 'accueil' });
    const other = (patch: object) => storage.setItem(KEY, JSON.stringify({ ...JSON.parse(storage.getItem(KEY)!), ...patch }));
    return { app, storage, other, tell };
  }

  it('changer de page ici n’efface pas le contrat saisi dans l’autre', async () => {
    const { app, storage, other } = await two();
    other({ contracts: mine, prices: { base: 0.2, t1: null, t2: null, sub: null } });
    app.setState({ view: 'pieces' });
    expect(JSON.parse(storage.getItem(KEY)!)).toMatchObject({ view: 'pieces', contracts: mine, prices: { base: 0.2 } });
  });

  it('les réglages du logement sont repris et redessinés, pas la page ni les filtres de l’autre', async () => {
    const { app, other, tell } = await two();
    const drawn = vi.fn();
    app.setRenderer(() => {}, drawn);
    other({ contracts: mine, view: 'historique', cat: 'heating' });
    tell(KEY);
    expect(app.state).toMatchObject({ contracts: mine, view: 'accueil', cat: 'all' });
    expect(drawn).toHaveBeenCalledTimes(1);
    other({ view: 'usages' }); // it only moves on
    tell(KEY);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it('les notes changées par l’autre sont oubliées au moment du dessin, pas avant', async () => {
    const { app, tell } = await two();
    const forgot = vi.fn();
    app.onDatasetLoaded(forgot);
    for (const k of ['intuis-history:sealed-with:data', 'intuis-history:invoices:demo', 'intuis-history:activity']) tell(k);
    app.dropMovedNotes();
    expect(forgot).not.toHaveBeenCalled();
    for (const k of ['intuis-history:invoices:data', 'intuis-history:shutters']) tell(k);
    expect(forgot).not.toHaveBeenCalled();
    app.dropMovedNotes();
    app.dropMovedNotes();
    expect(forgot).toHaveBeenCalledTimes(1);
  });

  it('resté sur l’écran de verrouillage, il relit à l’ouverture ce que l’autre a enregistré', async () => {
    const { app, storage, other, tell } = await two();
    app.setDataset(null);
    other({ contracts: mine, comfortThreshold: 18 });
    tell(KEY); // not followed while locked
    app.setDataset(dataset());
    expect(app.state).toMatchObject({ contracts: mine, comfortThreshold: 18 });
    app.setState({ contracts: [...app.state.contracts, { ...mine[0], from: '2025-01-01' }] });
    expect(JSON.parse(storage.getItem(KEY)!).contracts).toHaveLength(2);
  });

  it('un réglage que l’appareil n’a pas pu écrire survit au verrouillage, et de nouvelles données lues sur place ne changent pas de page', async () => {
    const { app, storage, other } = await two();
    const write = storage.setItem;
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    app.setState({ comfortThreshold: 18 });
    storage.setItem = write;
    app.setDataset(null);
    other({ contracts: mine, view: 'usages' });
    app.setDataset(dataset());
    expect(app.state).toMatchObject({ comfortThreshold: 18, contracts: mine });
    app.setState({ view: 'pieces' });
    expect(JSON.parse(storage.getItem(KEY)!)).toMatchObject({ comfortThreshold: 18, contracts: mine });
    other({ view: 'historique' });
    app.setDataset(dataset());
    expect(app.state.view).toBe('pieces');
  });

  it('les réglages de l’appareil et le profil locataire suivent aussi', async () => {
    const { app, storage, tell } = await two();
    const { setTenant, tenant } = await import('./tenant');
    expect([app.state.lockAfter, tenant().on]).toEqual([15, false]);
    storage.setItem('intuis-history:device', JSON.stringify({ lockAfter: 0, theme: 'dark' }));
    storage.setItem('intuis-history:tenant', JSON.stringify({ on: true, leaseFrom: '2025-01-01', leaseTo: null }));
    tell('intuis-history:device');
    tell('intuis-history:tenant');
    expect(app.state).toMatchObject({ lockAfter: 0, theme: 'dark', view: 'accueil' });
    setTenant({ leaseTo: '2026-01-01' });
    expect(JSON.parse(storage.getItem('intuis-history:tenant')!)).toEqual({ on: true, leaseFrom: '2025-01-01', leaseTo: '2026-01-01' });
  });
});
