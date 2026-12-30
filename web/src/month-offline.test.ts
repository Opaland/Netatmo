// #988: offline, a month never downloaded must not hide the yearly files the device has; and the
// backup lists the files of the meta published now, not of the one read at the unlock.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./crypto')>()),
  decryptEnvelope: async (env: unknown) => env,
}));
let saved: Blob | null = null;
vi.mock('./download', () => ({ downloadBlob: (b: Blob) => (saved = b) }));

const { clearDataCaches, forgetPartialLoads, isPartial, loadCurve, loadHourly, loadRoom30, loadStationHourly } = await import('./data');
const { downloadBackup, savedText } = await import('./backup');
const { WrongPassphrase } = await import('./crypto');
const { FROM_CACHE } = await import('./sw-cache-mark');
type Dataset = import('./data').Dataset;

let files: Record<string, unknown> = {};
/** Offline: a file the service worker does not have makes fetch reject. */
function serve(cached: Record<string, unknown>, offline = true): void {
  files = cached;
  vi.stubGlobal('navigator', { onLine: !offline });
  vi.stubGlobal('fetch', async (url: string) => {
    const doc = files[url.replace(/^.*\//, '').replace(/\.enc\.json$/, '')] ?? files[url.replace(/^.*\//, '')];
    if (!doc && offline) throw new TypeError('Failed to fetch');
    return doc ? new Response(JSON.stringify(doc), { headers: { 'content-type': 'application/json' } }) : new Response('', { status: 404 });
  });
}

const meta = {
  rooms: [],
  years: [],
  hourly_years: [2026, 2027],
  room30_years: [2026],
  linky_curve_years: [2026],
  station_hourly_years: [2026],
  month_files: { hourly: ['2026-12', '2027-01'], room30: ['2026-12'], linky30: ['2026-12'], station_h: ['2026-12'] },
  month_only_years: { hourly: [2027] },
};
const ds = () => ({ source: 'demo', key: {} as CryptoKey, meta }) as unknown as Dataset;
const annual = {
  '2026.hourly': { hourly: { a: { '2026-11-01T00': 1000 } } },
  '2026.room30': { rooms: { a: { '2026-11-01': [1, 1, 1, 1] } } },
  '2026.linky30': { curve: { '2026-11-01T00:00': 5 } },
  '2026.station_h': { hourly: { m: { '2026-11-01T00': [1, 2, null] } } },
};

afterEach(() => {
  clearDataCaches();
  vi.unstubAllGlobals();
});

describe('#988 hors ligne', () => {
  it('les fichiers annuels en cache restent affichés quand un mois manque', async () => {
    serve(annual);
    const d = ds();
    expect((await loadHourly(d)).get('a')!.get('2026-11-01T00')).toBe(1);
    expect((await loadRoom30(d)).get('a')!.size).toBe(1);
    expect((await loadCurve(d)).size).toBe(1);
    expect((await loadStationHourly(d)).get('m')!.size).toBe(1);
  });

  it('au retour du réseau, ce qui manquait est redemandé', async () => {
    serve(annual);
    const d = ds();
    expect((await loadCurve(d)).size).toBe(1);
    serve({ ...annual, '2026-12.linky30': { curve: { '2026-12-01T00:00': 6 } } }, false);
    forgetPartialLoads();
    expect((await loadCurve(d)).size).toBe(2);
  });

  it('un chargement complet est gardé', async () => {
    serve({ ...annual, '2026-12.linky30': { curve: { '2026-12-01T00:00': 6 } } });
    const d = ds();
    await loadCurve(d);
    serve({});
    forgetPartialLoads();
    expect((await loadCurve(d)).size).toBe(2);
  });

  it('rien en cache : le chargement échoue, comme avant', async () => {
    serve({});
    await expect(loadCurve(ds())).rejects.toThrow('Failed to fetch');
    serve({ '2026-12.linky30': { curve: {} } });
    await expect(loadCurve(ds())).rejects.toThrow('Failed to fetch'); // the yearly file is missing
  });
});

describe('#1165 en ligne', () => {
  const december = { '2026-12.linky30': { curve: { '2026-12-01T00:00': 6 } } };

  it('un échec passager sur un mois remonte, puis se réessaie', async () => {
    serve(annual);
    vi.stubGlobal('navigator', { onLine: true }); // the request fails, the device is online
    const d = ds();
    for (const load of [loadHourly, loadRoom30, loadCurve, loadStationHourly]) await expect(load(d), load.name).rejects.toThrow('Failed to fetch');
    serve({ ...annual, ...december }, false);
    expect((await loadCurve(d)).size).toBe(2);
  });

  it('un seul échec : la demande est refaite, rien ne manque et rien n’est dit', async () => {
    serve({ ...annual, ...december }, false);
    const served = fetch;
    let drops = 1;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('2026-12') && drops-- > 0) throw new TypeError('Failed to fetch');
      return served(url);
    });
    expect((await loadCurve(ds())).size).toBe(2);
    expect(drops).toBe(-1); // asked twice, not more
  });

  it('le réseau revient pendant le chargement : le mois est redemandé, le résultat est entier', async () => {
    serve(annual);
    const d = ds();
    const offline = fetch;
    let failed = 0;
    vi.stubGlobal('fetch', (url: string) =>
      offline(url).catch((err: unknown) => {
        failed++;
        // the event comes once the month has been left out, before the load settles
        setTimeout(() => {
          serve({ ...annual, ...december }, false);
          forgetPartialLoads();
        });
        throw err;
      }),
    );
    // the yearly file answers last: the load is still running when the network is back
    const failing = fetch;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('2026.linky30')) await new Promise((r) => setTimeout(r, 20));
      return failing(url);
    });
    const curve = await loadCurve(d);
    expect(failed).toBe(1);
    expect(curve.size).toBe(2);
    expect(isPartial(curve)).toBe(false);
  });

  it('un chargement sans un mois se dit partiel, vue par foyer comprise', async () => {
    serve(annual);
    const d = ds();
    expect(isPartial(await loadCurve(d))).toBe(true);
    expect(isPartial(await loadHourly({ ...d, roomMap: new Map([['a', 'b']]) }))).toBe(true);
    serve({ ...annual, ...december });
    expect(isPartial(await loadCurve(ds()))).toBe(false);
  });
});

describe('#988 sauvegarde', () => {
  const sealed = { v: 1, kdf: 'PBKDF2-SHA256', iter: 600_000, salt: 'c2VsZmljdGlm', ct: 'c', iv: 'i' };
  it('la liste vient de la méta publiée au moment de la sauvegarde', async () => {
    const now = { rooms: [], years: [], linky_curve_years: [2027], month_files: { linky30: ['2027-02'] }, month_only_years: { linky30: [2027] } };
    const env = (x: unknown) => ({ ...(x as object), ...sealed });
    serve({ 'keyinfo.json': { salt: 'c2VsZmljdGlm', iter: 600_000 }, meta: env(now), '2027-02.linky30': env({}) }, false);
    await downloadBackup('demo', async (e) => e as never);
    const bundle = JSON.parse(await saved!.text()) as { files: Record<string, unknown> };
    expect(Object.keys(bundle.files).sort()).toEqual(['2027-02.linky30.enc.json', 'meta.enc.json']);
  });

  // #1190: what the service worker gives past 4 s is marked (#1164)
  const some = { 'keyinfo.json': { salt: 'c2VsZmljdGlm', iter: 600_000 }, meta: { years: [2025, 2026], ...sealed }, 2025: sealed, 2026: sealed };
  const copied = (from: (url: string) => boolean) => {
    serve(some, false);
    const served = fetch;
    vi.stubGlobal('fetch', async (url: string) => {
      const resp = await served(url);
      if (resp.ok && from(url)) resp.headers.set(FROM_CACHE, '1');
      return resp;
    });
    saved = null;
    return downloadBackup('demo', async (e) => e as never);
  };

  it('réseau lent : jamais un état récent avec un fichier plus ancien, ni l’inverse', async () => {
    for (const slow of ['/2025.', '/meta.', '/keyinfo.']) {
      await expect(copied((url) => url.includes(slow)), slow).rejects.toThrow(/copie plus ancienne/);
      expect(saved).toBeNull();
    }
  });

  it('tout du réseau, ou tout de la copie de l’appareil (hors ligne) : la sauvegarde se fait', async () => {
    for (const from of [() => false, () => true]) {
      expect((await copied(from)).files).toBe(3);
      expect(saved).not.toBeNull();
    }
  });

  /** Offline: the worker gives its copies (marked), and rejects what it never kept, existing or not. */
  const offline = (files: Record<string, unknown>, open: (e: never) => Promise<unknown> = async (e) => e) => {
    serve(files, true);
    const served = fetch;
    vi.stubGlobal('fetch', async (url: string) => {
      const resp = await served(url);
      if (!resp.ok) throw new TypeError('Failed to fetch');
      resp.headers.set(FROM_CACHE, '1');
      return resp;
    });
    saved = null;
    return downloadBackup('demo', open as never);
  };

  it('#1190 hors ligne, un document qui n’existe peut-être pas n’arrête rien, et est nommé', async () => {
    const out = await offline(some);
    expect(out).toMatchObject({ files: 3, copies: true });
    expect(out.without).toContain('volets');
    expect(savedText(out)).toMatch(/copies de cet appareil.*volets/);
    expect(savedText({ files: 3, copies: false, without: [] })).toBe('Sauvegarde téléchargée (3 fichiers)');
  });

  it('#1190 hors ligne, un document que la méta annonce manque : refus, en français', async () => {
    await expect(offline({ ...some, 2025: undefined })).rejects.toThrow(/^réseau absent, et 2025\.enc\.json n’est pas gardé/);
    await expect(offline({ ...some, meta: { ...some.meta, has_linky: true } })).rejects.toThrow(/linky\.enc\.json n’est pas gardé/);
    expect(saved).toBeNull();
  });

  it('en ligne, un fichier annoncé par la méta mais absent du site : refus, jamais une sauvegarde dite réussie', async () => {
    const online = (files: Record<string, unknown>) => {
      serve(files, false);
      saved = null;
      return downloadBackup('demo', async (e) => e as never);
    };
    await expect(online({ ...some, 2025: undefined })).rejects.toThrow(/^2025\.enc\.json est annoncé mais absent du site/);
    await expect(online({ ...some, meta: { ...some.meta, has_linky: true } })).rejects.toThrow(/linky\.enc\.json est annoncé/);
    expect(saved).toBeNull();
    expect((await online(some)).files).toBe(3); // nothing proves the others exist: left aside
  });

  it('#1190 des copies d’avant et d’après un changement de phrase : refus, jamais une sauvegarde illisible', async () => {
    const old = { ...sealed, ct: 'ancien' };
    const open = async (e: { ct: string }) => {
      if (e.ct === 'ancien') throw new WrongPassphrase('Phrase de passe incorrecte');
      return e;
    };
    await expect(offline({ ...some, 2025: old }, open as never)).rejects.toThrow(/2025\.enc\.json ne s’ouvre pas avec la phrase de passe en cours.*en ligne/);
    // the keyinfo of the other passphrase: the restore reads nothing else
    await expect(offline({ ...some, 'keyinfo.json': { salt: 'YXV0cmVzZWw=', iter: 600_000 } })).rejects.toThrow(/ne s’ouvre pas/);
    await expect(offline({ ...some, meta: { ...old } }, open as never)).rejects.toThrow(/a changé/);
    expect(saved).toBeNull();
  });
});
