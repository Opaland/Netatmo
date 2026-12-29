// #1164: a dataset read in part from the copy of this device never passes for a complete one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FROM_CACHE, cacheMark, isFromCache } from './sw-cache-mark';

vi.mock('./crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./crypto')>()),
  decryptEnvelope: async (env: unknown) => ({ ...(env as object) }), // another object, as in reality
}));
const { clearDataCaches, forgetPartialLoads, isPartial, load, loadCurve, loadIaQuestions, loadRoomState, loadSolarDoc, loadTariffNote, readUpdated } = await import('./data');

const meta = { home: { id: 'h', name: 'Maison fictive' }, rooms: [], years: [2025, 2026], updated: '2026-12-29', linky_curve_years: [2026] };
const files: Record<string, unknown> = {
  meta,
  2025: { daily: {} },
  2026: { daily: {} },
  weather: { outdoor: {} },
  roomstate: { rooms: {} },
  '2026.linky30': { curve: { '2026-11-01T00:00': 5 } },
};
let asked: string[] = [];
/** The worker: `kept` names answered from its cache, the others from the network. */
function serve(kept: (name: string) => boolean, onLine = true) {
  asked = [];
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.replace(/^.*\//, '').replace(/\.enc\.json$/, '');
    asked.push(name);
    if (!files[name]) return new Response('', { status: 404 });
    const resp = new Response(JSON.stringify(files[name]), { headers: { 'content-type': 'application/json' } });
    return kept(name) ? cacheMark.cachedResponseWillBeUsed({ cachedResponse: resp }) : resp;
  });
}
const open = () => load('demo', {} as CryptoKey);

afterEach(() => {
  clearDataCaches();
  vi.unstubAllGlobals();
});

describe('#1164 la marque posée par le service worker', () => {
  it('la source copiée dans sw.js marche seule, et garde la réponse', async () => {
    const copy = new Function(`return ${cacheMark.cachedResponseWillBeUsed.toString()}`)() as typeof cacheMark.cachedResponseWillBeUsed;
    const resp = (await copy({ cachedResponse: new Response('{"a":1}', { headers: { 'content-type': 'application/json' } }) }))!;
    expect(isFromCache(resp)).toBe(true);
    expect(resp.headers.get(FROM_CACHE)).toBe('1');
    expect(resp.headers.get('content-type')).toBe('application/json');
    expect(await resp.json()).toEqual({ a: 1 });
    expect(await copy({ cachedResponse: undefined })).toBeNull(); // nothing kept: the worker goes on waiting
    expect(isFromCache(new Response(''))).toBe(false);
  });
});

describe('#1164 le jeu de données', () => {
  it.each([
    ['tout vient du réseau', () => false, { metaKept: false, mixed: false }],
    ['une année vient du cache', (n: string) => n === '2025', { metaKept: false, mixed: true }],
    ['la météo vient du cache', (n: string) => n === 'weather', { metaKept: false, mixed: true }],
    ['tout vient du cache (hors ligne)', () => true, { metaKept: true, mixed: false }],
  ])('%s', async (_, kept, reading) => {
    serve(kept);
    expect((await open()).reading).toEqual(reading);
  });

  it('un document lu ensuite depuis le cache, en ligne : mêlé, vue par foyer comprise', async () => {
    serve((n) => n === '2026.linky30');
    const raw = await open();
    expect(raw.reading!.mixed).toBe(false);
    await loadCurve({ ...raw });
    expect(raw.reading!.mixed).toBe(true);
  });

  it('un document lu ensuite hors ligne : partiel, redemandé au retour du réseau', async () => {
    serve(() => false);
    const d = await open();
    serve(() => true, false);
    expect(isPartial(await loadCurve(d))).toBe(true);
    await loadRoomState(d);
    expect(d.reading!.mixed).toBe(false);
    serve(() => false);
    expect(forgetPartialLoads()).toBe(true);
    expect(isPartial(await loadCurve(d))).toBe(false);
    await loadRoomState(d);
    expect(asked).toEqual(['2026.linky30', 'roomstate']);
  });

  it.each([
    ['tarif', { has_tariff_note: true }, loadTariffNote],
    ['solar', { has_solar: true }, loadSolarDoc],
    ['questions-ia', { has_ia_questions: true }, loadIaQuestions],
  ] as [string, object, (d: Awaited<ReturnType<typeof open>>) => Promise<unknown>][])('« %s » suit la même règle : mêlé en ligne, redemandé hors ligne', async (name, flag, read) => {
    files[name] = { period: '2026-11', model: 'm', generated: 'g', answers: [{ id: 'cher', question: 'Q ?', markdown: 'Texte.' }] };
    serve((n) => n === name);
    const d = await open();
    Object.assign(d.meta, flag);
    await read(d);
    expect(d.reading!.mixed).toBe(true);
    clearDataCaches();
    d.reading!.mixed = false;
    serve(() => true, false);
    await read(d);
    serve(() => false);
    expect(forgetPartialLoads()).toBe(true);
    await read(d);
    expect(asked).toEqual([name]);
  });

  it('ouvert hors ligne, tout en cache : rien de partiel, rien à redemander', async () => {
    serve(() => true, false);
    const d = await open();
    expect(isPartial(await loadCurve(d))).toBe(false);
    expect(d.reading).toEqual({ metaKept: true, mixed: false });
    expect(forgetPartialLoads()).toBe(false);
  });

  it('la date de collecte lue en cache ne répond que si elle est plus récente', async () => {
    serve(() => true);
    const d = await open();
    await expect(readUpdated(d)).rejects.toThrow('copie de cet appareil');
    expect(await readUpdated({ ...d, meta: { ...d.meta, updated: '2026-12-28' } })).toBe('2026-12-29');
    serve(() => false);
    expect(await readUpdated(d)).toBe('2026-12-29');
  });
});
