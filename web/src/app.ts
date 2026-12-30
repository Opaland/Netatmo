// Application state, loaded dataset and the render hook shared by every view.
// This module imports no view: views import it, and main.ts registers the renderer
// with setRenderer(), which keeps the module graph free of cycles.
import { forgetPartialLoads } from './data';
import type { Category, Granularity } from './aggregate';
import { NO_PRICES, type Prices } from './analysis';
import type { Dataset } from './data';
import { effectiveMapping } from './comfort';
import { bedroomIds, householdView, translateRooms } from './household';
import { KVAS, sameContract, validContract, validPeriod } from './contract';
import type { ContractPeriod } from './offers';
import { DEFAULT_LOCK_MINUTES, lockMinutes } from './session';
import { validGoals } from './goal';
import { isNoteKey } from './sealed-notes';
import { forgetUnsaved } from './local-store';
import { NS, currentSource, lsKey, openSource, sourceKey } from './scope';
import { ROOM_ID as ID } from './room-id';
import { DatasetDoc, DatasetHooks } from './loader';
import { track } from './ready';
import { CHART_DEFAULT, type ChartPrefs, chartPrefs } from './chart-prefs';
import { PERIOD_DEFAULT, historyPeriod } from './period-default';

/**
 * #308: the page shown, as its address without « # » (router.ts): « accueil », « piece-r-salon »,
 * « parametres-contrat »… The last one is remembered and reopened.
 */
export type View = string;
/** #308: v1.5 view names, mapped to the page that took their place. */
export const LEGACY_VIEWS: Record<string, string> = {
  overview: 'accueil',
  compare: 'historique',
  rooms: 'pieces',
  analyse: 'historique',
  comfort: 'confort',
  report: 'rapport',
  settings: 'parametres',
};
export type Theme = 'system' | 'light' | 'dark';
export type CatFilter = 'all' | Category;

export interface State {
  view: View;
  cat: CatFilter;
  rooms: string[] | null;
  period: string; // '12m' | 'all' | 'YYYY' (Historique, « Consommation en détail »)
  /** #311: the one period of Accueil. */
  home: 'month' | 'season' | '12m' | 'year';
  /** #301: the one period of the Usages tab and its detail pages. */
  meter: 'month' | 'season' | '12m' | 'year';
  /** #388: the one period of Pièces and of the page of a room (« maintenant » apart). */
  pieces: 'month' | 'season' | '12m' | 'year';
  /** #202: Pièces as a list (by cost) or on the plan of the house (when one is drawn). */
  piecesShow: 'list' | 'plan';
  gran: Granularity;
  split: 'category' | 'room';
  compareYears: number[];
  compareMode: 'monthly' | 'cumul' | 'season';
  /** #298: heating seasons shown in Comparer, by start year (null: the last three, current one included). */
  compareSeasons: number[] | null;
  roomsYear: number | null;
  focusRoom: string | null;
  prices: Prices;
  priceMode: 'trve' | 'manual';
  kva: number; // legacy (v1.1), migrated to contracts
  contracts: ContractPeriod[];
  contractLocalEdit: boolean; // S-12.1: edited here while a shared contract exists
  climate: boolean;
  /** #460: the signature with the stove's wood (default when wood is bought) or the electricity alone. */
  sigEnergy: 'wood' | 'elec';
  analyseYear: number | null;
  tempRoom: string | null;
  reportYear: number | null;
  stationMetric: 'temp' | 'hum' | 'co2';
  simKva: number | null; // comparator: simulate another subscribed power
  simple: boolean; // simple mode (S-7.1)
  showTables: boolean;
  lockAfter: number; // S-8.11: minutes without interaction before locking, 0 = never
  pinnedRoom: string | null; // S-7.8: room shown first in simple mode
  comfortThreshold: number; // °C, hours below it count as cold (S-11.3)
  /** S-3.8: Intuis room id -> station module key ('' = deliberately not linked). Shared later by S-12.1. */
  roomModuleMap: Record<string, string>;
  /** #467: « room module » pairs whose proposed link was declined (read through declinedPairs). */
  moduleMatchNo: string[];
  /** #152: goal of a room, % of kWh per degree day less than last winter (read through validGoals). */
  roomGoals: Record<string, number>;
  /**
   * S-12.2: bedrooms merged into « Chambres » on this device. Opt-in since v1.5 (the key was
   * `household`, on by default: renamed so that every device starts with the real per-room figures).
   */
  groupBedrooms: boolean;
  /** #309: colour theme of this device (system preference, or forced light / dark). */
  theme: Theme;
  /** #20: « Réglages du graphique » of this device, for every chart (chart-prefs.ts). */
  chart: ChartPrefs;
}

export const DEFAULT: State = {
  view: 'accueil',
  cat: 'all',
  rooms: null,
  // #736: the defaults of the periods, D115 (proposée, à confirmer), in period-default.ts only
  period: PERIOD_DEFAULT.historique,
  home: PERIOD_DEFAULT.accueil,
  meter: PERIOD_DEFAULT.usages,
  pieces: PERIOD_DEFAULT.pieces,
  piecesShow: 'list',
  gran: 'month',
  split: 'category',
  compareYears: [],
  compareMode: 'season', // maquette « Historique »: hiver contre hiver
  compareSeasons: null,
  roomsYear: null,
  focusRoom: null,
  prices: NO_PRICES,
  priceMode: 'trve',
  kva: 9,
  contracts: [],
  contractLocalEdit: false,
  climate: true, // maquette « Historique »: à climat égal (off without weather)
  sigEnergy: 'wood',
  analyseYear: null,
  tempRoom: null,
  reportYear: null,
  stationMetric: 'temp',
  simKva: null,
  simple: false,
  showTables: false,
  lockAfter: DEFAULT_LOCK_MINUTES,
  pinnedRoom: null,
  comfortThreshold: 19,
  roomModuleMap: {},
  moduleMatchNo: [],
  roomGoals: {},
  groupBedrooms: false,
  theme: 'system',
  chart: CHART_DEFAULT,
};

/** S-11.3: the cold thresholds offered (°C), in « Air et confort » and in ⚙ Affichage. */
export const COMFORT_THRESHOLDS = [17, 17.5, 18, 18.5, 19, 19.5, 20, 20.5, 21];

/**
 * #840: how each field of the state is read back from this device. A field that is not what it
 * should be (another type, out of its bounds, an unknown value) takes its default: a preference
 * edited by hand, written by another version or damaged left the app on « Chargement » forever
 * (`compareYears: "x"` made initDefaults throw). `undefined`: the default. Typed over every key of
 * State, so a new field cannot be added without saying how it is read.
 */
type Reader<T> = (v: unknown) => T | undefined;
/** One of the keys of `values` (a record, so that the compiler checks the list is complete). */
const oneOf =
  <T extends string>(values: Record<T, true>): Reader<T> =>
  (v) =>
    typeof v === 'string' && Object.hasOwn(values, v) ? (v as T) : undefined;
const PERIODS = { month: true, season: true, '12m': true, year: true } as const;
const bool: Reader<boolean> = (v) => (typeof v === 'boolean' ? v : undefined);
const text =
  (max: number): Reader<string> =>
  (v) =>
    typeof v === 'string' && v.length <= max ? v : undefined;
const idOrNull: Reader<string | null> = (v) => (v === null || (typeof v === 'string' && ID.test(v)) ? v : undefined);
const isYear = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1900 && (v as number) <= 2200;
const yearOrNull: Reader<number | null> = (v) => (v === null || isYear(v) ? v : undefined);
const years: Reader<number[]> = (v) => (Array.isArray(v) ? [...new Set(v.filter(isYear))].slice(0, 50) : undefined);
const ids: Reader<string[]> = (v) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, 200) : undefined);
const price = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? v : null);
const READERS: { [K in keyof State]: Reader<State[K]> } = {
  view: text(200), // a page address (router.ts reads it, an unknown one opens Accueil)
  cat: oneOf<CatFilter>({ all: true, heating: true, water_heater: true, ignore: true }),
  rooms: (v) => (v === null ? null : ids(v)),
  period: text(20), // historyPeriod() fits it to the years of the dataset
  home: oneOf(PERIODS),
  meter: oneOf(PERIODS),
  pieces: oneOf(PERIODS),
  piecesShow: oneOf({ list: true, plan: true }),
  gran: oneOf<Granularity>({ day: true, week: true, month: true, year: true }),
  split: oneOf({ category: true, room: true }),
  compareYears: years,
  compareMode: oneOf({ monthly: true, cumul: true, season: true }),
  compareSeasons: (v) => (v === null ? null : years(v)),
  roomsYear: yearOrNull,
  focusRoom: idOrNull,
  prices: (v) => {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    return { base: price(o.base), t1: price(o.t1), t2: price(o.t2), sub: price(o.sub) };
  },
  priceMode: oneOf({ trve: true, manual: true }),
  kva: (v) => (KVAS.includes(v as number) ? (v as number) : undefined),
  // #855: period by period, an unknown offer (renamed in OFFERS) drops that period only; a list
  // with no valid period at all is the default (none), as before
  contracts: (v) => (Array.isArray(v) ? (validContract(v.filter(validPeriod)) ?? undefined) : undefined),
  contractLocalEdit: bool,
  climate: bool,
  sigEnergy: oneOf({ wood: true, elec: true }),
  analyseYear: yearOrNull,
  tempRoom: idOrNull,
  reportYear: yearOrNull,
  stationMetric: oneOf({ temp: true, hum: true, co2: true }),
  simKva: (v) => (v === null || KVAS.includes(v as number) ? (v as number | null) : undefined),
  simple: bool,
  showTables: bool,
  lockAfter: lockMinutes, // #840, #841: never « abc », null or -5 minutes (the default instead)
  pinnedRoom: idOrNull,
  comfortThreshold: (v) => (COMFORT_THRESHOLDS.includes(v as number) ? (v as number) : undefined),
  roomModuleMap: (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const out: Record<string, string> = {};
    for (const [k, m] of Object.entries(v as Record<string, unknown>)) {
      // '' = deliberately not linked (S-3.8)
      if (ID.test(k) && typeof m === 'string' && (m === '' || ID.test(m))) Object.defineProperty(out, k, { value: m, enumerable: true, writable: true, configurable: true });
    }
    return out;
  },
  moduleMatchNo: (v) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 200))].slice(0, 500) : undefined),
  roomGoals: (v) => validGoals(v),
  groupBedrooms: bool,
  theme: oneOf<Theme>({ system: true, light: true, dark: true }),
  chart: (v) => chartPrefs(v),
};

/**
 * #840: the state as read back from this device (any JSON value, whatever its shape): every
 * field of State, each of its type and in its bounds, the defaults for the rest. What older
 * versions saved is migrated first (v1.0 single price, v1.4 `household`, v1.5 view names).
 */
export function parseState(raw: unknown): State {
  const saved: Record<string, unknown> = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
  // v1.0 stored a single price per kWh
  if (typeof saved.price === 'number' && !saved.prices) saved.prices = { ...NO_PRICES, base: saved.price };
  // v1.6 (#308): the five v1.5 views became pages of the new navigation
  if (typeof saved.view === 'string' && Object.hasOwn(LEGACY_VIEWS, saved.view)) saved.view = LEGACY_VIEWS[saved.view];
  // v1.4 persisted the household view as `household: true` by default: dropped (not a field
  // of State, like `price`), the view is opt-in
  const out: Record<string, unknown> = { ...DEFAULT };
  for (const k of Object.keys(READERS) as (keyof State)[]) {
    // a field absent is read as undefined: the default (`prices` and `chart`, objects, are rebuilt)
    const v = READERS[k](Object.hasOwn(saved, k) ? saved[k] : undefined);
    if (v !== undefined) out[k] = v;
  }
  return out as unknown as State;
}

const LS_KEY = lsKey('state');
/**
 * #1163: the settings of the device itself, common to the real home and to the demo. Every other
 * field of State belongs to the home it was set for: the demo has its own (`sourceKey`). Kept
 * apart as well: a theme chosen in the demo must not create the state of a real home never opened
 * here (its first launch would be skipped, onboarding.ts).
 */
const DEVICE_FIELDS = ['theme', 'lockAfter', 'showTables', 'chart'] as const satisfies readonly (keyof State)[];
const DEVICE_KEY = lsKey('device');
const deviceOf = (o: object) => Object.fromEntries(DEVICE_FIELDS.filter((k) => Object.hasOwn(o, k)).map((k) => [k, (o as State)[k]]));
function stored(key: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {}; // damaged, or storage unavailable
  }
}
/** The state of a source; the device settings, saved with the real home before #1163, are still read there. */
export function loadState(source = 'data'): State {
  const own = { ...stored(sourceKey(LS_KEY, source)) };
  for (const k of DEVICE_FIELDS) delete own[k];
  return parseState({ ...own, ...deviceOf(stored(LS_KEY)), ...deviceOf(stored(DEVICE_KEY)) });
}

/** Current state (live binding: always read it as `state`, never copy it). */
export let state = loadState();
/** The fields as last read from, or written to, this device: what differs in `state` was changed in this tab. */
let known: State = { ...state };
/** False when the last change could not be written (storage full, or refused by the browser). */
export let stateKept = true;

/** The fields changed in this tab and not written yet. */
const changedHere = (): Partial<State> => Object.fromEntries((Object.keys(state) as (keyof State)[]).filter((k) => state[k] !== known[k]).map((k) => [k, state[k]]));

/** Merge a patch, persist it and re-render. */
/** The state changed and saved without drawing: for a field being left, drawn once the press is over.
 * Only what changed here is written, over what the device holds now: another tab may have saved a contract
 * since, which a mere change of page here used to erase. */
export function keepState(patch: Partial<State>) {
  state = { ...state, ...patch };
  try {
    const changed = changedHere();
    const device = deviceOf(changed);
    localStorage.setItem(sourceKey(LS_KEY, currentSource()), JSON.stringify({ ...loadState(currentSource()), ...changed }));
    if (Object.keys(device).length) localStorage.setItem(DEVICE_KEY, JSON.stringify({ ...stored(DEVICE_KEY), ...device }));
    known = { ...state }; // once both are written: a device setting refused is tried again with the next change
    stateKept = true;
  } catch {
    stateKept = false; // said in ⚙ Paramètres (main.ts), where « enregistré sur cet appareil » is read
  }
}
export function setState(patch: Partial<State>) {
  keepState(patch);
  rerender();
}

// ------------------------------------------------------------------ render hook
let renderer: () => void = () => {};
let unasked: () => void = () => {};
/** main.ts registers the shell renderer here, and `aside`, for a redraw that nobody asked for (it waits for what is typed and not saved, unsaved.ts). */
export function setRenderer(fn: () => void, aside = fn) {
  renderer = fn;
  unasked = aside;
}
export function rerender() {
  renderer();
}

/** What is set for the home, not what a tab is showing: followed when another tab changes it, and taken along (carried.ts). */
export const HOME_FIELDS = ['contracts', 'contractLocalEdit', 'prices', 'priceMode', 'comfortThreshold', 'roomModuleMap', 'moduleMatchNo', 'roomGoals'] as const satisfies readonly (keyof State)[];
let notesMoved = false;
if (typeof window !== 'undefined') {
  // Another tab saved something: its settings are taken over, and the notes held in memory (an invoice
  // added to the old list erased the other tab's one) are read again, at the redraw: a form being
  // filled keeps its list until then.
  window.addEventListener('storage', (e: StorageEvent) => {
    if (!e.key) return;
    if (e.key === DEVICE_KEY) {
      // the lock delay, the theme: of the device, so of every tab (« jamais » chosen in one, the other still locked both)
      const patch = deviceOf(loadState());
      state = { ...state, ...patch };
      known = { ...known, ...patch };
      return unasked();
    }
    if (!ds) return;
    if (e.key === sourceKey(LS_KEY, ds.source)) {
      const now = loadState(ds.source);
      const moved = HOME_FIELDS.filter((k) => JSON.stringify(now[k]) !== JSON.stringify(state[k]));
      if (!moved.length) return;
      const patch = Object.fromEntries(moved.map((k) => [k, now[k]]));
      state = { ...state, ...patch };
      known = { ...known, ...patch };
    } else if (isNoteKey(e.key, ds.source)) notesMoved = true;
    else return;
    unasked();
  });
}
/** The notes a file has just replaced in this tab, until the page is drawn: a change not kept there is dropped. */
const replaced = new Set<string>();
export const noteReplaced = (name: string) => replaced.has(name);
/** Settings and notes were replaced in this tab by those of a file: everything is read again, here and in the
 * other tabs (the mark, a name isNoteKey knows, reaches those that listen to the notes only). */
export function dataImported(names: string[] = []) {
  notesMoved = true;
  for (const n of names) replaced.add(n);
  try {
    localStorage.setItem(`${NS}:imported:${currentSource()}`, String(Date.now()));
  } catch {
    /* storage full: the notes and the state still say it by themselves */
  }
  rerender();
}
/** Called as the page is about to be drawn: the notes another tab changed are forgotten, so read again. */
export function dropMovedNotes() {
  if (!notesMoved) return;
  notesMoved = false;
  if (ds) hooks.changed(ds, false);
  replaced.clear();
}

// ------------------------------------------------------------------ dataset
/** Decrypted dataset, null while locked (live binding). */
export let ds: Dataset | null = null;
let roomsWithData = new Set<string>();
const hooks = new DatasetHooks();

/**
 * Views register here what must be forgotten when the dataset SHOWN changes: another dataset,
 * the household view toggled, or the lock (#232: called with `ds` null, every cache emptied).
 */
export function onDatasetLoaded(fn: () => void) {
  hooks.onView(fn);
}

/** Once per freshly decrypted dataset, not when only the display changes (#255). */
export function onDatasetOpened(fn: () => void) {
  hooks.onOpen(fn);
}

/** On lock only: raw caches (decrypted files, memoised series) to empty (#232). */
export function onLock(fn: () => void) {
  hooks.onLock(fn);
}

/**
 * A document loaded on demand for the dataset shown (#247): see DatasetDoc. Forgotten when the
 * dataset shown changes or on lock; a failure is retried when the network comes back.
 */
const docs: DatasetDoc<Dataset, unknown>[] = [];
export function datasetDoc<T>(load: (d: Dataset) => Promise<T>): DatasetDoc<Dataset, T> {
  const doc = new DatasetDoc<Dataset, T>((d) => track(load(d))); // #260: the view is not ready while it loads
  docs.push(doc as DatasetDoc<Dataset, unknown>);
  onDatasetLoaded(() => doc.reset());
  return doc;
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    const partial = forgetPartialLoads(); // #988: loads made offline without a month
    if (!ds || (!partial && !docs.some((d) => d.status(ds) === 'failed'))) return;
    for (const d of docs) partial ? d.reset() : d.retry();
    unasked(); // #1168, #1190: not under what is typed and not saved
  });
  // #1165: online, a failure the network never announced is tried again on coming back to the app
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || navigator.onLine === false || !ds) return;
    const failed = docs.filter((d) => d.status(ds) === 'failed');
    failed.forEach((d) => d.retry());
    if (failed.length) unasked();
  });
}

/** Rooms shown in the app: not ignored, and with at least one record. */
export function activeRooms() {
  return ds!.meta.rooms.filter((r) => r.category !== 'ignore' && roomsWithData.has(r.id));
}

/** Install a freshly loaded dataset (or null when locking) and fix the state against it. */
export function setDataset(next: Dataset | null) {
  const fresh = next !== raw;
  const moved = !!next && next.source !== currentSource();
  if (next && (moved || !raw)) {
    // #1163: the demo opened after the real home, or the reverse: each has its own settings. Locking
    // changes nothing: what a view still saves goes to the source it was shown for.
    // Opened from the lock screen: read again, another tab may have saved a contract meanwhile (its events
    // are not followed while locked). What this tab could not write is kept over it.
    const mine = stateKept ? {} : changedHere();
    openSource(next.source);
    known = loadState(next.source);
    state = { ...known, ...(moved ? deviceOf(mine) : mine) };
  }
  raw = next;
  if (!next) {
    revealed = false; // S-12.2: the detail stays visible only until the next lock
    forgetUnsaved();
  }
  applyDisplay(fresh);
}

/** Links room → station module in force on the raw rooms, read or suggested (#1196). */
export function rawLinks(d: Dataset): Map<string, string> {
  if (!d.station) return new Map();
  const read = new Set(d.records.map((r) => r.room));
  return effectiveMapping(d.meta.rooms.filter((r) => r.category === 'heating' && read.has(r.id)), d.station.modules, state.roomModuleMap);
}

/** Apply the display transform (household view) to the raw dataset and run the hooks. */
function applyDisplay(fresh: boolean) {
  ds = raw && state.groupBedrooms && !revealed ? householdView(raw, rawLinks(raw)) : raw;
  if (ds) initDefaults(fresh);
  else {
    roomsWithData = new Set();
    hooks.changed(null, false);
  }
}

// ------------------------------------------------------------------ household view (S-12.2)
/** Dataset as decrypted, before the household view merges the bedrooms. */
let raw: Dataset | null = null;
/** #300: rooms of the dataset before the household view, the order that fixes room colours. */
export const rawRooms = () => (raw ?? ds)!.meta.rooms;

/**
 * The decrypted dataset with every room, whatever is displayed: for what must work on raw
 * room ids (cold alert sensors #242, cold-room question #241). Null while locked.
 */
export function rawDataset(): Dataset | null {
  return raw;
}

/** « Afficher le détail des chambres » was chosen since the last unlock (never persisted). */
let revealed = false;

/** Whether the bedrooms are merged right now, and whether there is anything to merge. */
export function householdStatus() {
  return { active: !!raw && ds !== raw, bedrooms: raw ? bedroomIds(raw.meta.rooms).length : 0, revealed, enabled: state.groupBedrooms };
}

/**
 * Show (true) or hide again (false) the bedrooms detail, until the next lock. A display
 * change only (#255): the decrypted files are reused, nothing is downloaded again.
 */
export function revealBedrooms(show: boolean, redraw = true) {
  revealed = show;
  if (raw) applyDisplay(false);
  if (redraw) rerender();
}

/** Turn the household view on or off on this device (persisted). */
export function setHousehold(on: boolean) {
  revealed = false;
  state = { ...state, groupBedrooms: on };
  if (raw) applyDisplay(false);
  setState({});
}

function initDefaults(fresh: boolean) {
  roomsWithData = new Set(ds!.records.map((r) => r.room));
  hooks.changed(ds, fresh);
  const years = ds!.meta.years;
  const valid = new Set(activeRooms().map((r) => r.id));
  const patch: Partial<State> = {};
  const one = (id: string | null) => {
    if (!id) return null;
    const t = translateRooms([id], ds!, raw!.meta.rooms);
    return t.length === 1 && valid.has(t[0]) ? t[0] : null;
  };
  if (!state.compareYears.length || state.compareYears.some((y) => !years.includes(y))) patch.compareYears = years.slice(-3);
  if (!state.roomsYear || !years.includes(state.roomsYear)) patch.roomsYear = years[years.length - 1];
  if (state.pinnedRoom) patch.pinnedRoom = one(state.pinnedRoom);
  if (state.focusRoom) patch.focusRoom = one(state.focusRoom);
  if (state.tempRoom) patch.tempRoom = one(state.tempRoom);
  if (state.rooms) {
    const kept = translateRooms(state.rooms, ds!, raw!.meta.rooms).filter((r) => valid.has(r));
    patch.rooms = kept.length ? kept : null;
  }
  if (historyPeriod(state.period, years) !== state.period) patch.period = historyPeriod(state.period, years);
  const lastYear = years[years.length - 1];
  if (!state.analyseYear || !years.includes(state.analyseYear)) patch.analyseYear = lastYear;
  if (!state.reportYear || !years.includes(state.reportYear)) {
    // #1076: the last year once it is complete, else the one before
    patch.reportYear = years.length > 1 && (ds!.meta.last_day ?? '') < `${lastYear}-12-31` ? years[years.length - 2] : lastYear;
  }
  if (!ds!.weather) patch.climate = false;
  // S-12.1: once the shared contract caught up with this device's edit, follow it again.
  const shared = validContract(ds!.meta.contract);
  if (state.contractLocalEdit && (!shared || (state.priceMode === 'trve' && sameContract(shared, state.contracts)))) {
    patch.contractLocalEdit = false;
  }
  state = { ...state, ...patch };
}

/** Root element of the application. */
export const app = document.getElementById('app')!;
