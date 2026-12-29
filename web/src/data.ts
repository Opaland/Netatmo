// Fetching the encrypted files and remembering the derived key on this device.

import { type DayRecord, type Meta, mergeYear, toRecords } from './aggregate';
import { loadOffers, loadTempo } from './offers';
import { type Hourly, type TariffMap, type TempoRow, type TrveRow, type Weather, parseTrveCsv } from './analysis';
import type { ShellyDoc } from './breakdown';
import type { Coverage } from './checks';
import { type DevicesDoc, type StationHealth, type TempoCheck, fillTempo } from './devices';
import type { DayHours, Night, StationHourly } from './comfort';
import { type FineKind, mergeParts, partNames } from './month-files';
import { type Envelope, type KeyInfo, decryptEnvelope, deriveKey } from './crypto';
import { migrateSealed, recordSealParams } from './sealed-notes';
import { plugConfigured } from './plug-sources';
import type { Room30, Room30Doc } from './room30';
import { type RememberedKey, freshKey } from './session';
import { askPersistence, writeMark } from './storage';
import { KEY_DB } from './scope';
import { track } from './ready';
import { isFromCache } from './sw-cache-mark';

export type Source = 'data' | 'demo';

/**
 * #353: folder of a source. In the demo only, `?fixture=<name>` in the address opens a named
 * test fixture (`demo-fixtures/<name>/`, made by `python -m collector fixtures` next to the build
 * for the end-to-end tests, never deployed). Real data always come from `data/`.
 */
export function dataDir(source: Source, search: string = typeof location === 'undefined' ? '' : location.search): string {
  if (source !== 'demo') return source;
  const name = new URLSearchParams(search).get('fixture');
  return name && /^[a-z0-9-]{1,40}$/.test(name) ? `demo-fixtures/${name}` : 'demo';
}

/**
 * #1164: where a dataset was read. `metaKept`: its meta is the copy of this device (offline, or a
 * network too slow), so the other copies are expected. `mixed`: its meta came from the network and
 * at least one document did not: that one may be older. One object for the raw dataset and its
 * household view: a document read on demand later on can still mark it.
 */
export interface Reading {
  metaKept: boolean;
  mixed: boolean;
  /** « Actualiser » already done for this collection: not offered a second time for it. */
  refreshed?: boolean;
}

export interface Dataset {
  source: Source;
  key: CryptoKey;
  meta: Meta;
  reading?: Reading;
  records: DayRecord[];
  tariffs: TariffMap;
  temps: Map<string, Map<string, [number, number | null]>>; // room -> day -> [measured, setpoint]
  weather: Weather | null;
  /** S-3.12 (#221): day -> [mean wind km/h, gust km/h | null] and day -> rain mm (Open-Meteo). */
  wind?: Map<string, [number, number | null]>;
  rain?: Map<string, number>;
  /** #452: day -> global radiation MJ/m² (Open-Meteo), for the days with little sun. */
  sun?: Map<string, number>;
  /** #799: the temperatures announced for the days after the collection (never measures) and the day they were read, as filed: read by forecast.ts (readForecast, readMade) where they are shown, off the first screen. */
  forecast?: unknown;
  forecastMade?: unknown;
  indoor: Map<string, number>;
  linky: Map<string, number>; // day -> kWh, whole home
  insights: Insights | null;
  estimated: Set<string>; // "room|day" rebuilt from a monthly total
  coverage: Coverage | null; // room -> "YYYY-MM" -> [real, estimated, missing] days, from the collector (S-1.10)
  trve: TrveRow[]; // EDF regulated HP/HC tariff history (CRE open data)
  offers: Map<string, TrveRow[]>; // price history per supplier offer
  pmax: Map<string, number>; // day -> max power drawn (kVA), Linky
  tempo: { rows: TempoRow[]; days: Map<string, number> };
  station: Station | null;
  shelly?: ShellyDoc | null; // S-1.17: Shelly plugs, daily Wh (small document)
  devices?: DevicesDoc | null; // v1.5: health of the devices (devices.enc.json, small document)
  pmaxAt?: Map<string, string>; // #219: day -> local HH:MM of the Linky peak
  linkyIndex?: Record<string, Record<string, number>>; // #277: rate period -> day -> index (Wh)
  tempoCheck?: TempoCheck; // #278: gateway colours vs the public Tempo calendar (days filled from the gateway)
  roomMap?: Map<string, string>; // S-12.2: rooms merged by the household view (hourly documents follow it)
}

export interface Station {
  modules: Record<string, { name: string; type: string; indoor: boolean }>;
  daily: Record<string, Record<string, [number, number, number, number | null, number | null]>>; // [min, max, mean, hum, co2]
  nightly?: Record<string, Record<string, Night>>; // module -> night D (22 h → 7 h) -> CO₂ hours (S-11.1)
  hours?: Record<string, Record<string, DayHours>>; // module -> day -> humid / cold hours (S-11.2, S-11.3)
  health?: StationHealth; // #215: module -> day -> [battery %, signal, answering]
  pressure?: Record<string, Record<string, [number, number | null, number | null, number | null]>>; // #220: [mean, min, max, trend] hPa
  noise?: Record<string, Record<string, { n: number; loud: number }>>; // #220 (opt-in): noisy hours per day
}

/** Public CRE file, refreshed at each deploy; bundled copy as fallback. */
async function loadTrve(): Promise<TrveRow[]> {
  try {
    const resp = await fetch('tarifs/Option_HPHC.csv', { cache: 'no-cache' });
    if (!resp.ok || (resp.headers.get('content-type') ?? '').includes('text/html')) return [];
    return parseTrveCsv(await resp.text());
  } catch {
    return [];
  }
}

export interface Insights {
  generated: string;
  model: string;
  period: string;
  markdown: string;
  verified?: boolean;
  facts?: unknown;
  pseudonyms?: Record<string, string>; // S-5.7: "Pièce A" -> real name, kept here, never sent
  usage?: InsightUsage; // S-5.8
}

/** #720: an unusual day explained by the AI (daynotes.enc.json, collector/daynote.py). */
export interface DayNote {
  day: string;
  generated: string;
  model: string;
  markdown: string;
  verified?: boolean;
  facts?: unknown;
  pseudonyms?: Record<string, string>;
  usage?: InsightUsage;
}
export interface DayNotes {
  entries?: Record<string, DayNote>;
}

/** #721: the appliances of a month commented by the AI (electromenager.enc.json, collector/appliances.py). */
export interface ApplianceNote {
  period: string;
  generated: string;
  model: string;
  markdown: string;
  verified?: boolean;
  facts?: unknown;
  pseudonyms?: Record<string, string>;
  usage?: InsightUsage;
}

/** #722: the reviews of a heating season or a year written by the AI (bilan.enc.json, collector/review.py),
 * one entry per period (« saison-2025-2026 », « annee-2025 »), the shape of an appliance note. */
export interface ReviewNotes {
  entries?: Record<string, ApplianceNote>;
}

/** The review of `period`, or null: none written, or not the shape the collector writes (A9: hasOwn). */
export function reviewNoteOf(doc: ReviewNotes | null | undefined, period: string): ApplianceNote | null {
  const entries = doc && typeof doc === 'object' ? doc.entries : null;
  if (!entries || typeof entries !== 'object' || !Object.hasOwn(entries, period)) return null;
  const note = applianceNoteOf(entries[period]);
  return note && note.period === period ? note : null;
}

/** #727: the answers of a month to the fixed questions, written by the AI (questions-ia.enc.json,
 * collector/questions.py): one per question the collector had enough facts for, real names put back. */
export interface IaAnswer {
  id: string;
  question: string;
  markdown: string;
}
export interface IaQuestions {
  period: string;
  generated: string;
  model: string;
  answers: IaAnswer[];
  verified?: boolean;
  facts?: unknown;
  pseudonyms?: Record<string, string>;
  usage?: InsightUsage;
}

/** The answers, or null: none written, or not the shape the collector writes. An answer without its
 * question, its id or its text is dropped (never shown under another question), and so is an id seen twice. */
export function iaQuestionsOf(doc: unknown): IaQuestions | null {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const d = doc as Partial<IaQuestions>;
  if (typeof d.period !== 'string' || typeof d.model !== 'string' || typeof d.generated !== 'string' || !Array.isArray(d.answers)) return null;
  const seen = new Set<string>();
  const answers = (d.answers as unknown[]).filter((a): a is IaAnswer => {
    if (!a || typeof a !== 'object') return false;
    const { id, question, markdown } = a as Partial<IaAnswer>;
    const ok = typeof id === 'string' && /^[a-z][a-z-]*$/.test(id) && !seen.has(id) && typeof question === 'string' && !!question.trim() && typeof markdown === 'string' && !!markdown.trim();
    if (ok) seen.add(id);
    return ok;
  });
  return answers.length ? ({ ...d, answers } as IaQuestions) : null;
}

/** The note, or null: none written, or not the shape the collector writes. */
export function applianceNoteOf(doc: unknown): ApplianceNote | null {
  if (!doc || typeof doc !== 'object') return null;
  const note = doc as Partial<ApplianceNote>;
  return typeof note.markdown === 'string' && note.markdown.trim() && typeof note.period === 'string' ? (note as ApplianceNote) : null;
}

/** The text of `day`, or null: none written, or not the shape the collector writes (a key read with
 * `Object.hasOwn`, never `in`: A9). */
export function dayNoteOf(doc: DayNotes | null | undefined, day: string): DayNote | null {
  const entries = doc?.entries;
  if (!entries || typeof entries !== 'object' || !Object.hasOwn(entries, day)) return null;
  const note = entries[day];
  return note && typeof note === 'object' && typeof note.markdown === 'string' && note.markdown.trim() ? note : null;
}

export interface InsightUsage {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cost_usd: number;
  cost_eur: number;
  served_by?: string[];
}

interface YearDoc {
  daily?: Record<string, Record<string, number>>;
  tariffs?: Record<string, Record<string, [number, number, number]>>;
  temps?: Record<string, Record<string, [number, number | null]>>;
  estimated?: Record<string, Record<string, number>>;
  coverage?: Record<string, Record<string, [number, number, number]>>;
}

export class NoData extends Error {}

/** #1164: the documents (and their envelopes) the service worker answered from its cache. */
const kept = new WeakSet<object>();
const isKept = (doc: unknown): boolean => !!doc && typeof doc === 'object' && kept.has(doc);
function markKept<T>(doc: T, from: boolean): T {
  if (from && doc && typeof doc === 'object') kept.add(doc);
  return doc;
}

async function getJson<T>(url: string): Promise<T> {
  const resp = await fetch(url, { cache: 'no-cache' });
  // 404 on GitHub Pages; dev/preview servers answer missing files with index.html.
  if (resp.status === 404 || (resp.headers.get('content-type') ?? '').includes('text/html')) throw new NoData(url);
  if (!resp.ok) throw new Error(`${url} : HTTP ${resp.status}`);
  return markKept((await resp.json()) as T, isFromCache(resp));
}

/** An encrypted document of `source`, opened. */
async function sealed<T>(source: Source, name: string, key: CryptoKey): Promise<T> {
  const env = await getJson<Envelope>(`${dataDir(source)}/${name}.enc.json`);
  return markKept(await decryptEnvelope<T>(env, key), isKept(env));
}

async function optional<T>(source: Source, name: string, key: CryptoKey): Promise<T | null> {
  try {
    return await sealed<T>(source, name, key);
  } catch (err) {
    if (err instanceof NoData) return null;
    throw err;
  }
}

/**
 * #1164: a document read on demand. A copy of this device beside a meta that came from the network may
 * be older than it: online, the dataset is mixed (« Actualiser » is offered again); offline, it is
 * read again when the network comes back, as a load without a month (#988).
 */
async function onDemand<T>(ds: Dataset, name: string): Promise<T | null> {
  const read = () => optional<T>(ds.source, name, ds.key);
  const doc = await read().catch(async (err: unknown) => {
    // #1165: online, a request the network dropped is made once more before the failure is said
    if (!(err instanceof TypeError) || !online()) throw err;
    await new Promise((done) => setTimeout(done, RETRY_MS));
    return read();
  });
  if (isKept(doc) && ds.reading && !ds.reading.metaKept) {
    if (online()) ds.reading.mixed = true;
    else {
      incomplete.add(doc as object);
      partial.push(() => {}); // a document kept by its view only (loadSolarDoc) is read again too
    }
  }
  return doc;
}
const RETRY_MS = 1000;

/** What is read in a document keeps its mark (`isPartial`). */
function shaped<T extends object>(doc: unknown, out: T | null): T | null {
  if (out && isPartial(doc as object | null)) incomplete.add(out);
  return out;
}

/** #988: the document of each year of a fine series: its yearly file and its monthly files. */
async function yearDocs<T extends object>(ds: Dataset, kind: FineKind, years: number[]): Promise<{ docs: (T | null)[]; lost: boolean }> {
  // Offline, a month never downloaded is left out: what the device has stays shown. Nothing at all
  // read: the load fails, as before. A yearly file that cannot be fetched fails it too, and so does
  // any file online (#1165): a passing failure is said and tried again, never shown as complete.
  let failure: TypeError | null = null;
  let old = false; // #1164
  const read = (name: string) =>
    onDemand<T>(ds, name).then((doc) => ((old ||= !!doc && incomplete.has(doc)), doc)).catch((err: unknown) => {
      if (online() || !(err instanceof TypeError) || !/^\d{4}-\d{2}\./.test(name)) throw err;
      failure = err;
      return null;
    });
  const docs = await Promise.all(years.map(async (y) => mergeParts(await Promise.all(partNames(ds.meta, kind, y).map(read)))));
  if (failure && docs.every((d) => !d)) throw failure;
  return { docs, lost: !!failure || old };
}

const online = () => navigator.onLine !== false;

// #988: the loads made without a month, forgotten when the network comes back (app.ts).
const incomplete = new WeakSet<object>();
let partial: (() => void)[] = [];
/** #1165: a document read on demand offline without a month, or from an older copy (#1164): what is
 * built from it says so. */
export const isPartial = (doc: object | null | undefined): boolean => !!doc && incomplete.has(doc);
/** Forget them; true when there were some (what was built from them is to be loaded again). */
export function forgetPartialLoads(): boolean {
  const forget = partial.splice(0);
  forget.forEach((f) => f());
  return forget.length > 0;
}

export async function keyInfo(source: Source): Promise<KeyInfo> {
  return getJson<KeyInfo>(`${dataDir(source)}/keyinfo.json`);
}

export async function unlock(source: Source, passphrase: string): Promise<CryptoKey> {
  const info = await keyInfo(source);
  const key = await deriveKey(passphrase, info);
  // Validate immediately so a typo is reported on the unlock screen.
  await decryptEnvelope(await getJson<Envelope>(`${dataDir(source)}/meta.enc.json`), key);
  // #139: notes of this device sealed before a rekey are carried over to the new key (same passphrase).
  await migrateSealed(source, passphrase, info, key);
  return key;
}

/**
 * #139: open the data with a remembered key, and record the derivation the device's notes are
 * sealed with. #517: the parameters recorded are those read BEFORE the data opened: a rekey
 * published meanwhile would change keyinfo.json, and a second read after the load would record
 * the new parameters for notes still sealed with the old key. Read (fully) first, the parameters
 * can only be older than the data: when they are the new ones, the old key does not open the
 * data and nothing is recorded. `open` and `info` are injected by the tests.
 */
export async function openRemembered(source: Source, key: CryptoKey, open = load, info = keyInfo): Promise<Dataset> {
  const params = await info(source).catch(() => null); // offline: recorded at the next unlock
  const ds = await open(source, key);
  if (params) recordSealParams(source, params);
  return ds;
}


/** `meta.updated` as published now (new-data.ts): has the collection moved on since `ds` was read?
 * #1164: the copy of this device, when it says nothing newer, is no answer: a failed read. */
export async function readUpdated(ds: Dataset): Promise<string | undefined> {
  const meta = await sealed<Meta>(ds.source, 'meta', ds.key);
  if (isKept(meta) && !(meta.updated > ds.meta.updated)) throw new Error('meta : copie de cet appareil');
  return meta.updated;
}

export async function load(source: Source, key: CryptoKey): Promise<Dataset> {
  const meta = await sealed<Meta>(source, 'meta', key);
  const [years, weatherDoc, linkyDoc, insights, trve, station, offers, tempo, shelly, devices] = await Promise.all([
    Promise.all(
      meta.years.map(async (y) => {
        return [String(y), await sealed<YearDoc>(source, String(y), key)] as const;
      }),
    ),
    optional<{
      source?: string;
      outdoor?: Record<string, [number, number, number]>;
      indoor?: Record<string, number>;
      wind?: Record<string, [number, number | null]>;
      rain?: Record<string, number>;
      sun?: Record<string, number>;
      forecast?: unknown;
      forecast_made?: unknown;
    }>(
      source,
      'weather',
      key,
    ),
    optional<{ daily?: Record<string, number>; pmax?: Record<string, number>; pmax_at?: Record<string, string>; index?: Record<string, Record<string, number>> }>(
      source,
      'linky',
      key,
    ),
    optional<Insights>(source, 'insights', key),
    loadTrve(),
    optional<Station>(source, 'station', key),
    loadOffers(),
    loadTempo(),
    // #782: asked only when the collector says Shelly is configured; a home without it has no file (no 404)
    plugConfigured(meta as Meta & { sources?: Record<string, unknown> }, 'shelly') ? optional<ShellyDoc>(source, 'shelly', key) : Promise.resolve(null),
    optional<DevicesDoc>(source, 'devices', key),
  ]);
  const tariffs: TariffMap = new Map();
  const temps: Dataset['temps'] = new Map();
  const estimated = new Set<string>();
  let coverage: Coverage | null = null;
  for (const [year, doc] of years) {
    if (doc.coverage) {
      coverage ??= new Map();
      for (const [room, months] of Object.entries(doc.coverage)) {
        const m = coverage.get(room) ?? new Map<string, [number, number, number]>();
        for (const [k, v] of Object.entries(months)) m.set(k, v);
        coverage.set(room, m);
      }
    }
    mergeYear(doc.tariffs, year, tariffs); // #532: the day's own year file wins, as for the energy
    mergeYear(doc.temps, year, temps);
    for (const [room, days] of Object.entries(doc.estimated ?? {})) for (const d of Object.keys(days)) estimated.add(`${room}|${d}`);
  }
  // Tariff values are stored in Wh like everything else: convert to kWh once.
  for (const days of tariffs.values()) for (const [d, v] of days) days.set(d, [v[0] / 1000, v[1] / 1000, v[2] / 1000]);
  const outdoor = weatherDoc?.outdoor ? new Map(Object.entries(weatherDoc.outdoor)) : null;
  // #278: the gateway colour fills the days the public calendar lacks (only when both agree).
  const tempoCheck = fillTempo(tempo.days, devices?.tempo, meta.last_day ?? '9999-12-31');
  const metaKept = isKept(meta);
  return {
    source,
    key,
    meta,
    reading: { metaKept, mixed: !metaKept && [...years.map(([, d]) => d), weatherDoc, linkyDoc, insights, station, shelly, devices].some(isKept) },
    records: toRecords(meta, Object.fromEntries(years.map(([y, d]) => [y, d.daily ?? {}]))),
    tariffs,
    temps,
    weather: outdoor && outdoor.size ? outdoor : null,
    wind: new Map(Object.entries(weatherDoc?.wind ?? {})),
    rain: new Map(Object.entries(weatherDoc?.rain ?? {})),
    sun: new Map(Object.entries(weatherDoc?.sun ?? {})),
    forecast: weatherDoc?.forecast,
    forecastMade: weatherDoc?.forecast_made,
    indoor: new Map(Object.entries(weatherDoc?.indoor ?? {})),
    linky: new Map(Object.entries(linkyDoc?.daily ?? {}).map(([d, wh]) => [d, wh / 1000])),
    insights,
    estimated,
    coverage,
    trve,
    offers,
    tempo,
    pmax: new Map(Object.entries(linkyDoc?.pmax ?? {})),
    station: station?.daily && Object.keys(station.daily).length ? station : null,
    shelly,
    devices,
    pmaxAt: new Map(Object.entries(linkyDoc?.pmax_at ?? {})),
    linkyIndex: linkyDoc?.index,
    tempoCheck,
  };
}

// ------------------------------------------------------------ documents loaded on demand
// #255: the caches are keyed by the data key (shared by the raw dataset and its household
// view), so toggling the household view neither downloads nor decrypts anything again: the
// room merge of the hourly documents is applied afterwards. #232: emptied on lock.
type Cache<V> = WeakMap<CryptoKey, Map<string, Promise<V>>>;
let caches: { hourly: Cache<Hourly>; station: Cache<StationHourly>; roomState: Cache<import('./windows').RoomState | null>; curve: Cache<Map<string, number>>; ha: Cache<import('./ha').HaDoc | null>; room30: Cache<Room30>; volets: Cache<import('./shutters').VoletsDoc | null>; meross: Cache<ShellyDoc | null>; dayNotes: Cache<DayNotes | null>; applianceNote: Cache<ApplianceNote | null>; reviews: Cache<ReviewNotes | null>; iaQuestions: Cache<IaQuestions | null>; iaReglages: Cache<unknown>; weekNote: Cache<unknown>; tariffNote: Cache<unknown> };
/** Forget every decrypted document (on lock). */
export function clearDataCaches() {
  caches = { hourly: new WeakMap(), station: new WeakMap(), roomState: new WeakMap(), curve: new WeakMap(), ha: new WeakMap(), room30: new WeakMap(), volets: new WeakMap(), meross: new WeakMap(), dayNotes: new WeakMap(), applianceNote: new WeakMap(), reviews: new WeakMap(), iaQuestions: new WeakMap(), iaReglages: new WeakMap(), weekNote: new WeakMap(), tariffNote: new WeakMap() };
  merged = new WeakMap();
  partial = [];
}
let merged = new WeakMap<Hourly, WeakMap<Map<string, string>, Hourly>>();
clearDataCaches();

/** #1165: the network came back during the load: the `online` event found nothing to forget, so the
 * load is made again here (online, a month that fails is a failure). */
async function whole<V>(fetch: () => Promise<V>): Promise<V> {
  const v = await fetch();
  return incomplete.has(v as object) && online() ? fetch() : v;
}

/** One load per (data key, name); a failed load is forgotten so that it can be tried again. */
function once<V>(cache: Cache<V>, ds: Dataset, name: string, fetch: () => Promise<V>): Promise<V> {
  let m = cache.get(ds.key);
  if (!m) cache.set(ds.key, (m = new Map()));
  let p = m.get(name);
  if (!p) {
    const own = m;
    p = track(whole(fetch)); // #260: counted until settled (view ready signal)
    own.set(name, p);
    const drop = () => own.get(name) === p && own.delete(name);
    p.then((v) => {
      if (incomplete.has(v as object)) partial.push(drop);
    }, drop);
  }
  return p;
}

/**
 * Hourly documents are big (≈ 9 000 points per room and per year): loaded only when a view
 * needs them, once per dataset. `since` (YYYY-MM-DD) limits the load to the years from that
 * day on (#251): the Synthèse cards need 30 days, the Analyse 12 months; the research export
 * takes everything. A load already covering the asked years is reused.
 */
export function hourlyYears(ds: Dataset, since?: string): number[] {
  const all = (ds.meta as Meta & { hourly_years?: number[] }).hourly_years ?? [];
  const from = since ? Number(since.slice(0, 4)) : -Infinity;
  return all.filter((y) => y >= from);
}
export function loadHourly(ds: Dataset, since?: string): Promise<Hourly> {
  const years = hourlyYears(ds, since);
  let loads = caches.hourly.get(ds.key);
  if (!loads) caches.hourly.set(ds.key, (loads = new Map()));
  let p: Promise<Hourly> | undefined;
  for (const [k, q] of loads) {
    const have = new Set(k.split(','));
    if (years.every((y) => have.has(String(y)))) p = q;
  }
  p ??= once(caches.hourly, ds, years.join(','), () => fetchHourly(ds, years));
  return ds.roomMap?.size ? p.then((h) => mergeRooms(h, ds.roomMap!)) : p;
}

async function fetchHourly(ds: Dataset, years: number[]): Promise<Hourly> {
  const out: Hourly = new Map();
  const { docs, lost } = await yearDocs<{ hourly?: Record<string, Record<string, number>> }>(ds, 'hourly', years);
  if (lost) incomplete.add(out);
  // #550: an hour in two year files: the value of the file of its own year (mergeYear)
  docs.forEach((doc, i) => mergeYear(doc?.hourly, years[i], out, (wh: number) => wh / 1000));
  return out;
}

/** The household view of raw hourly data: merged rooms summed (once per raw data and room map). */
export function mergeRooms(h: Hourly, roomMap: Map<string, string>): Hourly {
  let per = merged.get(h);
  if (!per) merged.set(h, (per = new WeakMap()));
  let out = per.get(roomMap);
  if (out) return out;
  out = new Map();
  for (const [raw, hours] of h) {
    const room = roomMap.get(raw) ?? raw;
    if (room === raw) {
      out.set(room, hours);
      continue;
    }
    const m = new Map(out.get(room) ?? []);
    for (const [k, kwh] of hours) m.set(k, (m.get(k) ?? 0) + kwh);
    out.set(room, m);
  }
  if (incomplete.has(h)) incomplete.add(out);
  per.set(roomMap, out);
  return out;
}

/** Station hourly readings (S-11): loaded only when the comfort view needs them. */
export function loadStationHourly(ds: Dataset): Promise<StationHourly> {
  return once(caches.station, ds, 'station', () => fetchStationHourly(ds));
}

async function fetchStationHourly(ds: Dataset): Promise<StationHourly> {
  const out: StationHourly = new Map();
  const years = ds.meta.station_hourly_years ?? [];
  const { docs, lost } = await yearDocs<{ hourly?: Record<string, Record<string, [number | null, number | null, number | null]>> }>(ds, 'station_h', years);
  if (lost) incomplete.add(out);
  docs.forEach((doc, i) => mergeYear(doc?.hourly, years[i], out)); // #550: as the energy
  return out;
}

/** Daily room states from the hourly snapshots (E13, roomstate.enc.json), loaded on demand, once
 * per dataset (Confort, Analyse, Synthèse and the absences share it). */
export function loadRoomState(ds: Dataset): Promise<import('./windows').RoomState | null> {
  return once(caches.roomState, ds, 'roomstate', () => onDemand<import('./windows').RoomState>(ds, 'roomstate'));
}

/** Home Assistant daily aggregates (S-1.18, ha.enc.json), loaded on demand. */
export function loadHa(ds: Dataset): Promise<import('./ha').HaDoc | null> {
  return once(caches.ha, ds, 'ha', () => onDemand<import('./ha').HaDoc>(ds, 'ha'));
}

/** Shutter readings sent by the NAS (#200, volets.enc.json), loaded on demand; null without NAS. */
export function loadVolets(ds: Dataset): Promise<import('./shutters').VoletsDoc | null> {
  return once(caches.volets, ds, 'volets', () => onDemand<import('./shutters').VoletsDoc>(ds, 'volets'));
}

/**
 * #702: the Meross plugs (meross.enc.json, #701: keys m0, m1…, finished days, Wh), loaded on demand
 * by the screens that show them (Électroménager, Autres usages en détail, ⚙ Sources), once per
 * dataset; null without the flag `has_meross` (no request at all for the other homes).
 */
/** #720: the unusual days explained by the AI (daynotes.enc.json), once the collector wrote one. */
export function loadDayNotes(ds: Dataset): Promise<DayNotes | null> {
  if (!ds.meta.has_day_notes) return Promise.resolve(null);
  return once(caches.dayNotes, ds, 'daynotes', () => onDemand<DayNotes>(ds, 'daynotes'));
}

/** #721: the appliances of the last month commented by the AI (electromenager.enc.json), once written. */
export function loadApplianceNote(ds: Dataset): Promise<ApplianceNote | null> {
  if (!ds.meta.has_appliance_note) return Promise.resolve(null);
  return once(caches.applianceNote, ds, 'electromenager', () => onDemand<unknown>(ds, 'electromenager').then((d) => shaped(d, applianceNoteOf(d))));
}

/** #722: the reviews of the seasons and years written by the AI (bilan.enc.json), once written. */
export function loadReviews(ds: Dataset): Promise<ReviewNotes | null> {
  if (!ds.meta.has_bilan) return Promise.resolve(null);
  return once(caches.reviews, ds, 'bilan', () => onDemand<ReviewNotes>(ds, 'bilan'));
}

/** #727: the answers of the month to the fixed questions, written by the AI (questions-ia.enc.json), once written. */
export function loadIaQuestions(ds: Dataset): Promise<IaQuestions | null> {
  if (!ds.meta.has_ia_questions) return Promise.resolve(null);
  return once(caches.iaQuestions, ds, 'questions-ia', () => onDemand<unknown>(ds, 'questions-ia').then((d) => shaped(d, iaQuestionsOf(d))));
}

/** #793: « Le mot de la semaine » (semaine.enc.json), once written; its shape is checked by
 * week-note.ts, loaded with the card. */
export function loadWeekNote(ds: Dataset): Promise<unknown> {
  if (!ds.meta.has_week_note) return Promise.resolve(null);
  return once(caches.weekNote, ds, 'semaine', () => onDemand<unknown>(ds, 'semaine'));
}

/** #792: the proposed changes of the schedule (reglages-ia.enc.json), once written; the shape is checked by
 * ia-reglages.ts, loaded with « Mes plannings ». */
export function loadIaReglages(ds: Dataset): Promise<unknown> {
  if (!ds.meta.has_ia_reglages) return Promise.resolve(null);
  return once(caches.iaReglages, ds, 'reglages-ia', () => optional<unknown>(ds.source, 'reglages-ia', ds.key));
}

/** #794: what the last change of tariff changes (tarif.enc.json), once written; its shape is checked by
 * tariff-note.ts, loaded with the card. */
export function loadTariffNote(ds: Dataset): Promise<unknown> {
  if (!ds.meta.has_tariff_note) return Promise.resolve(null);
  return once(caches.tariffNote, ds, 'tarif', () => onDemand<unknown>(ds, 'tarif'));
}

export function loadMeross(ds: Dataset): Promise<ShellyDoc | null> {
  if (!ds.meta.has_meross) return Promise.resolve(null);
  return once(caches.meross, ds, 'meross', () => onDemand<ShellyDoc>(ds, 'meross'));
}

/** #204 + #356: solar.enc.json (location and production profile), null without one. Not
 * cached here: the views keep it with datasetDoc, forgotten on lock. */
export const loadSolarDoc = (ds: Dataset): Promise<unknown> => ((ds.meta as { has_solar?: boolean }).has_solar ? onDemand<unknown>(ds, 'solar') : Promise.resolve(null));

/** Linky 30-min load curve (S-1.11), one document per year, loaded on demand, once per dataset
 * (the curve card and the breakdown card both need it). */
export function loadCurve(ds: Dataset): Promise<Map<string, number>> {
  return once(caches.curve, ds, 'curve', () => fetchCurve(ds));
}

async function fetchCurve(ds: Dataset): Promise<Map<string, number>> {
  const years = (ds.meta as Meta & { linky_curve_years?: number[] }).linky_curve_years ?? [];
  const { docs, lost } = await yearDocs<import('./curve').CurveDoc>(ds, 'linky30', years);
  const curve = (await import('./curve')).curveOfDocs(docs, years); // #550: as the energy; #582: with the marks
  if (lost) incomplete.add(curve);
  return curve;
}

/**
 * Per-room half hours (S-1.26), one document per year (≈ 1.5 MB each): loaded only when a view
 * needs them, from the year of `since` on, once per dataset (a load covering the asked years is
 * reused). Raw rooms: the caller merges them for the household view if it shows energy.
 */
export function room30Years(ds: Dataset, since?: string): number[] {
  const from = since ? Number(since.slice(0, 4)) : -Infinity;
  return (ds.meta.room30_years ?? []).filter((y) => y >= from);
}
export function loadRoom30(ds: Dataset, since?: string): Promise<Room30> {
  const years = room30Years(ds, since);
  for (const [k, q] of caches.room30.get(ds.key) ?? []) {
    const have = new Set(k.split(','));
    if (years.every((y) => have.has(String(y)))) return q;
  }
  return once(caches.room30, ds, years.join(','), async () => {
    const { docs, lost } = await yearDocs<Room30Doc>(ds, 'room30', years);
    const out = (await import('./room30')).mergeDocs(docs, years);
    if (lost) incomplete.add(out);
    return out;
  });
}

// ------------------------------------------------------------ remembered key (IndexedDB)
// #229: scoped to the app's path (scope.ts).
const DB = KEY_DB;
const STORE = 'keys';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** S-8.11: the key is kept with the date it was remembered (REMEMBER_DAYS at most). */
export async function rememberKey(source: Source, key: CryptoKey, now = Date.now()): Promise<void> {
  try {
    const entry: RememberedKey = { key, at: now };
    await tx('readwrite', (s) => s.put(entry, source));
    // S-7.9: remember that a key was kept (date only) and ask the browser not to evict it.
    writeMark({ source, at: now });
    void askPersistence();
  } catch {
    /* private browsing: just don't remember */
  }
}

/** The remembered key, or null; an expired (or undated, v1.2) key is forgotten. */
export async function recallKey(source: Source, now = Date.now()): Promise<CryptoKey | null> {
  try {
    const entry = await tx('readonly', (s) => s.get(source));
    const key = freshKey(entry, now);
    if (!key && entry !== undefined) await tx('readwrite', (s) => s.delete(source));
    return key;
  } catch {
    return null;
  }
}

export async function forgetKeys(): Promise<void> {
  writeMark(null); // forgotten on purpose: no "erased by the browser" message next time
  try {
    await tx('readwrite', (s) => s.clear());
  } catch {
    /* ignore */
  }
}
