// S-1.33 (#1194): « Emporter mes saisies ». What is typed in the app lives in one browser only: a file,
// sealed with the data key (crypto.ts sealLocal, as the notes of the device), takes it to another
// device or to another address of the site. This module holds the ONE list of what goes with it
// (CARRIED) and of what stays (LEFT); carried.test.ts fails on a stored name that is in neither.
// No DOM here: the card is views/carry.ts, loaded on demand like this module.
import { isDay } from './aggregate';
import { DEFAULT, HOME_FIELDS, type State, ds, keepState, parseState, rawDataset, state, stateKept } from './app';
import { validBudgetScope, validPlan } from './bill';
import { validDeclared } from './breakdown';
import { hcThresholdOk } from './checks';
import { coldJson, householdCold, parseColdDraft } from './cold';
import { sameContract, validContract } from './contract';
import { type KeyInfo, deriveKey, keyInfoFields, openLocal, sealLocal } from './crypto';
import { loadSolarDoc } from './data';
import { EV_POWERS, parseEvInput } from './ev';
import { emptyPlan, parsePlan, planJson } from './floorplan';
import { plural } from './glossary';
import { parseHaLinks } from './ha';
import { teleworkDaysOf, validEdits } from './habits';
import { HP_SHARES, parseHeatPumpInputs } from './heatpump';
import { parseHotWaterInputs } from './hotwater';
import { validVotes } from './insight';
import { validInvoices } from './invoice';
import { loadNote, noteKept, noteKey, updateNote } from './local-store';
import { validLower } from './lower';
import { readMarketOffer } from './market-offer';
import { parseActs } from './mes-gestes';
import { LS_BUDGET_ALERT, budgetOk, co2Ok, readPref, writePref } from './money';
import { parseHcRanges } from './offpeak';
import type { ContractPeriod } from './offers';
import { panelJson, parsePanel, type Panel } from './panel';
import { ROOM_ID } from './room-id';
import { parseStopped, stoppedJson } from './room-offline';
import { lsKey, sourceKey } from './scope';
import { opensWith, sealParams } from './sealed-notes';
import { shellyKey, validShellyPrefs } from './shelly-prefs';
import { changeNotes, cleanEvenings, loadNotes, shuttersKey } from './shutters';
import { type LocationDraft, asLocation, locationJson, parseLocation, parseLocationDraft, parseSolarDoc, parseSolarInputs } from './solar';
import { validAnswers } from './stove-fires';
import { parseTenant, setTenant } from './tenant';
import { sharedStopped } from './views/offline-rooms';
import { refusedForm } from './views/offpeak-state';
import { panelFull, sharedPanel } from './views/panel-state';
import { planFull, sharedPlan } from './views/plan-state';
import { sharedWood } from './views/wood-state';
import { parseWood, woodJson } from './wood';
import { validWorks } from './works';

export const FORMAT = 'intuis-history-saisies/1';
/** A browser keeps 5 MB of settings for a site; sealed again in base64, a true file stays under this. */
export const MAX_BYTES = 12_000_000;

/** The home shown: its settings, and the key its notes are sealed with. */
export interface Home {
  source: string;
  key: CryptoKey;
}

/** Same content, whatever the order in which the fields were written. */
export const same = (a: unknown, b: unknown) => sorted(a) === sorted(b);
const sorted = (v: unknown) =>
  JSON.stringify(v, (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** One thing kept on the device. A value is `null` when nothing is typed (a list emptied, the defaults). */
interface Place {
  /** Its name in the file. */
  name: string;
  /** The value read back by the reader of its screen, `null` for nothing or nothing readable. */
  read: (v: unknown) => unknown;
  /** `kept`: false when what is shown could not be written on the device; `locked`: another passphrase holds it. */
  load: (h: Home) => Promise<{ value: unknown; kept: boolean; locked?: boolean }>;
  /** Replace `shown` by `value`; nothing is written when the device no longer holds `shown` (another tab). */
  save: (h: Home, value: unknown, shown: unknown) => Promise<'kept' | 'failed' | 'moved'>;
}

type Read = (v: unknown) => unknown;
/** For a list, a form: what its reader gives for nothing at all is « nothing typed ». */
const typedOnly =
  (parse: Read): Read =>
  (v) => {
    const out = parse(v);
    return same(out, parse(null)) ? null : out;
  };
/** For a draft not sent to the household yet: empty is a choice (« no room stopped »), only its absence is nothing. */
const draft =
  (parse: Read): Read =>
  (v) =>
    v === null || v === undefined ? null : parse(v);

/** A note sealed on the device (local-store.ts). `blank`: what its screen reads when there is none. */
function note(name: string, parse: Read, isDraft = false): Place {
  const read = (isDraft ? draft : typedOnly)(parse);
  const blank = isDraft ? null : parse(null);
  const whole = isDraft ? read : parse; // as its screen holds it: a change made there starts from it
  return {
    name,
    read,
    async load({ source, key }) {
      if (!(await opensWith(readPref(noteKey(name, source)), key))) return { value: null, kept: true, locked: true };
      return { value: read(await loadNote(name, source, key, whole, blank)), kept: noteKept(name, source) };
    },
    async save({ source, key }, value, shown) {
      let moved = false;
      const { kept } = await updateNote(name, source, key, whole, blank, (now) => ((moved = !same(read(now), shown)) ? now : (value ?? blank)), (v) => read(v) === null);
      return moved ? 'moved' : kept ? 'kept' : 'failed';
    },
  };
}

/** A setting in clear. `at`: its key; `text`: kept as it is, not as JSON. */
function pref(name: string, read: Read, o: { at?: (source: string) => string; text?: boolean; put?: (v: unknown, source: string) => void } = {}): Place {
  const at = o.at ?? ((source: string) => sourceKey(lsKey(name), source));
  const now = (source: string) => {
    try {
      const raw = readPref(at(source));
      return read(o.text || raw === null ? raw : JSON.parse(raw));
    } catch {
      return null;
    }
  };
  const put = o.put ?? ((v: unknown, source: string) => writePref(at(source), v === null ? null : o.text ? String(v) : JSON.stringify(v)));
  return {
    name,
    read,
    load: async ({ source }) => ({ value: now(source), kept: true }),
    async save({ source }, value, shown) {
      if (!same(now(source), shown)) return 'moved';
      put(value, source);
      return same(now(source), value) ? 'kept' : 'failed'; // a write refused by the browser is silent
    },
  };
}

type HomeField = (typeof HOME_FIELDS)[number];
/** A setting of the home in the state of the app (app.ts HOME_FIELDS), followed by the other tabs. */
function field(k: HomeField): Place {
  const read: Read = (v) => {
    const out = parseState({ [k]: v })[k];
    return same(out, DEFAULT[k]) ? null : out;
  };
  return {
    name: `state.${k}`,
    read,
    load: async () => ({ value: read(state[k]), kept: stateKept }),
    async save(_, value, shown) {
      if (!same(read(state[k]), shown)) return 'moved';
      keepState({ [k]: value ?? DEFAULT[k] } as Partial<State>);
      return stateKept ? 'kept' : 'failed';
    },
  };
}

const evenings: Read = (v) => cleanEvenings(Array.isArray(v) ? v : []);
/** The evenings « volets fermés », through their own functions: what could not be written is kept until the lock. */
const shutters: Place = (() => {
  const clear = pref('shutters', typedOnly(evenings), { at: shuttersKey });
  const now = (source: string) => clear.read(loadNotes(source));
  const kept = async (h: Home) => same((await clear.load(h)).value, now(h.source));
  return {
    ...clear,
    load: async (h) => ({ value: now(h.source), kept: await kept(h) }),
    async save(h, value, shown) {
      if (!same(now(h.source), shown)) return 'moved';
      changeNotes(() => (value ?? []) as string[], h.source);
      return (await kept(h)) ? 'kept' : 'failed';
    },
  };
})();

const num = (ok: (v: number) => boolean): Read => (v) => (typeof v === 'number' && ok(v) ? v : null);

/** The household's version of what an item holds here, for an item that exists on both sides. */
interface Household {
  /** None is recorded. */
  none: boolean;
  /** Does this device's version say something else? */
  differs: (v: Values) => boolean;
}
const dataset = () => rawDataset() ?? ds;
/** `text`: the canonical text of a version, how two compare; `blank`: what no version at all amounts to. */
const against =
  <T>(name: string, shared: () => T | null, text: (v: T) => string, blank: T): Item['household'] =>
  async () => {
    const now = text(shared() ?? blank);
    return { none: now === text(blank), differs: (v) => v[name] !== null && text(v[name] as T) !== now };
  };
/** The location is in a document of its own: not readable (offline, another version), there is one, and nothing says it is the same. */
const locationHousehold: Item['household'] = async () => {
  const d = dataset();
  const doc = d && (await loadSolarDoc(d).then((v) => ({ loc: v === null ? null : (parseSolarDoc(v) ?? undefined)?.location }), () => ({ loc: undefined })));
  const loc = doc ? doc.loc : null;
  return {
    none: loc === null,
    differs(v) {
      const typed = v['location-draft'] as LocationDraft | null;
      if (!typed || [typed.commune, typed.lat, typed.lon, ...typed.roofs.flatMap((r) => Object.values(r))].every((x) => !x.trim())) return false; // a form opened, nothing typed
      const read = parseLocation(asLocation(typed));
      return !loc || !read || locationJson(read) !== locationJson(loc);
    },
  };
};
/** The contract typed here stands over the household's only once « modifié ici »; the same one, only for typed prices. */
const contractHousehold: Item['household'] = async () => {
  const shared = validContract(dataset()?.meta.contract);
  return { none: !shared, differs: (v) => !shared || v['state.contractLocalEdit'] === true || !sameContract(shared, v['state.contracts'] as ContractPeriod[]) };
};

export interface Item {
  id: string;
  label: string;
  places: Place[];
  /** What two versions are compared on, when not everything they hold counts. */
  plain?: (v: Values) => unknown;
  /** The place without which the others say nothing (a scope without its budget). */
  main?: string;
  /** Only for what the household may have too: the same is not taken along, another one is never switched on by itself. */
  household?: () => Promise<Household>;
  /** What it counts, for « 3 factures »; without it, the setting is there or not. */
  count?: { of: (v: Record<string, any>) => number; one: string; many?: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Kept under one name whatever the home shown: left out of the demo (its file would hold the real one). */
  realOnly?: boolean;
  after?: (source: string) => void;
  /** Its last change is on the screen only: it went over a limit, or was refused (#1190). */
  unkept?: () => boolean;
}
const size = (v: unknown) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0);
const counted = (name: string, one: string, many?: string): Item['count'] => ({ of: (v) => size(v[name]), one, many });
const NOT_SENT = 'pas encore enregistré pour le foyer';

/** What goes in the file, in the order of the screen. */
export const CARRIED: Item[] = [
  { id: 'invoices', label: 'Factures', places: [note('invoices', validInvoices)], count: counted('invoices', 'facture') },
  { id: 'works', label: 'Surfaces et travaux', places: [note('works', validWorks)], count: { of: (v) => size(v.works?.surfaces) + size(v.works?.markers), one: 'entrée' } },
  { id: 'absences', label: 'Absences', places: [note('absences', validEdits)], count: { of: ({ absences: a }) => size(a?.added) + size(a?.dismissed) + size(a?.earlier), one: 'correction' } },
  { id: 'acts', label: 'Mes gestes', places: [note('acts', parseActs)], count: counted('acts', 'geste') },
  { id: 'stove-answers', label: 'Soirs de feu confirmés', places: [note('stove-answers', validAnswers)], count: counted('stove-answers', 'réponse') },
  { id: 'shutters', label: 'Soirs « volets fermés »', places: [shutters], count: counted('shutters', 'soir') },
  { id: 'lower', label: 'Niveau inférieur', places: [note('lower', validLower)], count: { of: ({ lower: l }) => size(l?.rooms) + size(l?.markers) + (l?.probe ? 1 : 0), one: 'entrée' } },
  { id: 'postes', label: 'Appareils saisis à la main', places: [note('postes', validDeclared)], count: counted('postes', 'appareil') },
  { id: 'budget', label: 'Budget annuel', main: 'budget', places: [pref('budget', num(budgetOk)), pref('budget-scope', (v) => (validBudgetScope(v) === 'home' ? 'home' : null), { text: true })], after: (source) => writePref(sourceKey(LS_BUDGET_ALERT, source), null) }, // another budget: its alert starts afresh, as in views/budget.ts
  { id: 'bill-plan', label: 'Mensualités', places: [pref('bill-plan', validPlan)] },
  { id: 'contracts', label: 'Contrat', main: 'state.contracts', household: contractHousehold, places: [field('contracts'), field('contractLocalEdit')], count: { of: (v) => size(v['state.contracts']), one: 'période' } },
  { id: 'prices', label: 'Prix saisis', places: [field('prices'), field('priceMode')] },
  { id: 'offre-marche', label: 'Offre de marché', places: [note('offre-marche', readMarketOffer, true)] },
  { id: 'offpeak-ranges', label: 'Heures creuses saisies', places: [note('offpeak-ranges', parseHcRanges)], count: counted('offpeak-ranges', 'plage'), unkept: () => refusedForm() !== null },
  { id: 'tenant', label: 'Mode locataire et bail', places: [pref('tenant', typedOnly(parseTenant), { put: (v) => setTenant(parseTenant(v)) })] },
  { id: 'comfort', label: 'Seuil de confort', places: [field('comfortThreshold')] },
  { id: 'goals', label: 'Objectifs des pièces', places: [field('roomGoals')], count: counted('state.roomGoals', 'objectif') },
  { id: 'co2-factor', label: 'Facteur CO₂', places: [pref('co2-factor', num(co2Ok))] },
  { id: 'modules', label: 'Liaisons entre pièces et modules', places: [field('roomModuleMap'), field('moduleMatchNo')], count: { of: (v) => size(v['state.roomModuleMap']) + size(v['state.moduleMatchNo']), one: 'réponse' } },
  { id: 'ha-rooms', label: 'Liaisons Home Assistant', places: [pref('ha-rooms', typedOnly(parseHaLinks), { at: (source) => noteKey('ha-rooms', source) })], count: counted('ha-rooms', 'capteur') },
  { id: 'shelly', label: 'Noms et rôles des prises', places: [pref('shelly', typedOnly(validShellyPrefs), { at: shellyKey })], count: { of: ({ shelly: s }) => new Set([...Object.keys(s?.names ?? {}), ...Object.keys(s?.roles ?? {})]).size, one: 'prise' } },
  { id: 'telework', label: 'Télétravail', places: [pref('telework-room', (v) => (typeof v === 'string' && ROOM_ID.test(v) ? v : null), { text: true }), pref('telework-days', (v) => teleworkDaysOf(v).join() || null, { text: true })] },
  { id: 'hc-threshold', label: 'Seuil d’alerte du chauffe-eau', places: [pref('hc-threshold', num(hcThresholdOk))] },
  { id: 'ev', label: 'Simulateur de voiture électrique', places: [pref('ev', typedOnly((v) => parseEvInput(v, EV_POWERS)))] },
  { id: 'heatpump', label: 'Simulateur de pompe à chaleur', places: [pref('heatpump', typedOnly((v) => parseHeatPumpInputs(v, HP_SHARES)))] },
  { id: 'solar', label: 'Simulateur solaire', places: [pref('solar', typedOnly(parseSolarInputs))] },
  { id: 'pvgis-import', label: 'Profil solaire importé (PVGIS)', places: [note('pvgis-import', parseSolarDoc, true)] },
  { id: 'hotwater', label: 'Simulateur de chauffe-eau thermodynamique', places: [pref('hotwater', typedOnly(parseHotWaterInputs))] },
  { id: 'insight-votes', label: 'Avis sur l’analyse du mois', places: [pref('insight-votes', typedOnly(validVotes), { at: () => lsKey('insight-votes') })], count: counted('insight-votes', 'avis', 'avis'), realOnly: true },
  { id: 'wood-draft', label: `Bois du poêle, ${NOT_SENT}`, household: against('wood-draft', sharedWood, woodJson, parseWood(null)), places: [note('wood-draft', parseWood, true)], count: { of: (v) => size(v['wood-draft']?.purchases), one: 'achat' } },
  { id: 'plan-draft', label: `Plan de la maison, ${NOT_SENT}`, household: against('plan-draft', sharedPlan, planJson, emptyPlan()), places: [note('plan-draft', parsePlan, true)], unkept: planFull },
  // #1241: a breaker's old name (`was`) is kept for the other tabs only (panelJson): no difference
  { id: 'panel-draft', plain: (v) => v['panel-draft'] && panelJson(v['panel-draft'] as Panel), label: `Tableau électrique, ${NOT_SENT}`, household: against('panel-draft', sharedPanel, panelJson, { boards: [] }), places: [note('panel-draft', parsePanel, true)], unkept: panelFull },
  { id: 'location-draft', label: `Localisation et toits, ${NOT_SENT}`, household: locationHousehold, places: [note('location-draft', parseLocationDraft, true)] },
  { id: 'stopped-draft', label: `Pièces arrêtées, ${NOT_SENT}`, household: against('stopped-draft', sharedStopped, stoppedJson, []), places: [pref('stopped-draft', draft(parseStopped))], count: counted('stopped-draft', 'pièce') },
  { id: 'cold-draft', label: `Alerte froid, ${NOT_SENT}`, household: against('cold-draft', () => householdCold(dataset()?.meta ?? {}), (c) => (c.rooms.length ? coldJson(c) : ''), { threshold: 14, days: 1, rooms: [] }), places: [pref('cold-draft', draft(parseColdDraft))], count: { of: (v) => size(v['cold-draft']?.rooms), one: 'pièce' } },
];

/** What stays on the device, and the names it is kept under. Said on the card as written here. */
export const LEFT: { label: string; names: string[] }[] = [
  // the passphrase and the GitHub token are never written on the device: no name here to leave out
  { label: 'la phrase de passe, la clé « Rester connecté » et le jeton GitHub', names: ['remembered', 'sealed-with'] },
  { label: 'l’abonnement aux notifications, lié à cet appareil et à cette adresse : à réactiver', names: ['push'] },
  { label: 'l’affichage de cet appareil : thème, vue simple, pièce épinglée, verrouillage, périodes choisies', names: ['state', 'device', 'recon'] },
  { label: 'le rapport d’audit des données : à rouvrir depuis son fichier', names: ['audit-donnees'] },
  { label: 'ce que l’appli a déjà montré ici (présentation, nouveautés, changements de tarif)', names: ['onboarding', 'seen-version', 'grid-seen', 'budget-alert', 'locked', 'activity', 'migrated', 'imported'] },
];

/** The fields of the state that stay (« affichage »): a new field is put here or in HOME_FIELDS, or this does not compile. */
export const STATE_LEFT = {
  view: 0, cat: 0, rooms: 0, period: 0, home: 0, meter: 0, pieces: 0, piecesShow: 0, gran: 0, split: 0, compareYears: 0, compareMode: 0, compareSeasons: 0,
  roomsYear: 0, focusRoom: 0, kva: 0, climate: 0, sigEnergy: 0, analyseYear: 0, tempRoom: 0, reportYear: 0, stationMetric: 0, simKva: 0, simple: 0, showTables: 0,
  lockAfter: 0, pinnedRoom: 0, groupBedrooms: 0, theme: 0, chart: 0,
} satisfies Record<Exclude<keyof State, HomeField>, 0>;

const itemsOf = (source: string) => CARRIED.filter((i) => !i.realOnly || source !== 'demo');

type Values = Record<string, unknown>;
interface Held {
  values: Values;
  kept: boolean;
  locked: boolean;
}
async function held(item: Item, h: Home): Promise<Held> {
  const out: Held = { values: {}, kept: true, locked: false };
  for (const p of item.places) {
    const { value, kept, locked } = await p.load(h);
    out.values[p.name] = value;
    out.kept &&= kept;
    out.locked ||= !!locked;
  }
  return out;
}
const empty = (v: Values) => Object.values(v).every((x) => x === null);
/** Nothing typed: a contract « modifié ici » without a period, a budget's scope without its amount. */
const nothing = ({ main }: Item, v: Values) => empty(v) || (!!main && v[main] === null);

// ------------------------------------------------------------------ export
export interface Made {
  text: string;
  /** What the file holds, by label. */
  taken: string[];
  /** Notes sealed with another passphrase: they cannot be read, so not taken. */
  locked: string[];
  /** Already saved for the household: the other device has it from there. */
  shared: string[];
  /** Their last change is not on the device, so not in the file. */
  unkept: string[];
}
export async function makeFile(h: Home, made: string): Promise<Made> {
  const saisies: Values = {};
  const taken: string[] = [];
  const locked: string[] = [];
  const shared: string[] = [];
  const unkept: string[] = [];
  for (const item of itemsOf(h.source)) {
    const now = await held(item, h);
    if (now.locked) locked.push(item.label);
    if (item.unkept?.()) unkept.push(item.label.replace(`, ${NOT_SENT}`, ''));
    if (nothing(item, now.values)) continue;
    if (item.household && !(await item.household()).differs(now.values)) {
      shared.push(item.label);
      continue;
    }
    taken.push(item.label);
    for (const [k, v] of Object.entries(now.values)) if (v !== null) saisies[k] = v;
  }
  // the PUBLIC derivation of the key (data/keyinfo.json): after a rekey, the passphrase of that day still opens the file
  const keyinfo = sealParams(h.source, h.key);
  return { text: JSON.stringify({ format: FORMAT, ...(keyinfo ? { keyinfo } : {}), ...(await sealLocal({ source: h.source, made, saisies }, h.key)) }), taken, locked, shared, unkept };
}

// ------------------------------------------------------------------ reading a file
export interface Carried {
  /** Day it was made, null when it does not say. */
  made: string | null;
  /** By item id, only those the file holds. */
  items: Map<string, Values>;
  /** Entries this version does not know or cannot read: said, never passed over in silence. */
  skipped: number;
  /** By item id, what was read only in part: « 1 sur 3 », or '' when it does not count. */
  partial: Map<string, string>;
}
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const own = (o: Record<string, unknown>, k: string) => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Does `raw` hold something `read` does not? A file of this app is written from values its readers give back whole. */
function loses(raw: unknown, read: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  if (typeof raw !== 'object') return raw !== read;
  if (!read || typeof read !== 'object' || Array.isArray(raw) !== Array.isArray(read)) return true;
  if (Array.isArray(raw) && raw.length !== (read as unknown[]).length) return true;
  return Object.entries(raw).some(([k, v]) => loses(v, own(read as Record<string, unknown>, k)));
}

/** What the file holds once opened, each value through the reader of its screen; null when it is not one of ours. */
export function readContent(v: unknown, source: string): Carried | { error: string } {
  const o = obj(v);
  const all = o && obj(own(o, 'saisies'));
  if (!o || !all) return { error: 'Ce fichier s’ouvre, mais ne contient pas de saisies.' };
  if (own(o, 'source') !== source)
    return { error: source === 'demo' ? 'Ce fichier vient de votre logement, pas de la démonstration : quittez la démo, puis reprenez-le.' : 'Ce fichier vient de la démonstration : ses saisies sont fictives.' };
  const items = new Map<string, Values>();
  const partial = new Map<string, string>();
  let read = 0;
  for (const item of itemsOf(source)) {
    const values: Values = {};
    const typed: Values = {};
    let part = false;
    for (const p of item.places) {
      const raw = own(all, p.name);
      let value = raw === undefined ? null : p.read(raw); // no reader throws, whatever it is given (fuzz.test.ts)
      const lost = value !== null && loses(raw, value);
      if (lost && same(value, p.read({}))) value = null; // nothing of a draft was read: not « no wood »
      else part ||= lost;
      typed[p.name] = raw;
      values[p.name] = value;
      if (value !== null) read++;
    }
    if (nothing(item, values)) continue;
    items.set(item.id, values);
    if (!part) continue;
    const [of, n] = item.count ? [item.count.of(typed), item.count.of(values)] : [0, 0];
    partial.set(item.id, of > n ? `${n} sur ${of}` : '');
  }
  const made = own(o, 'made');
  return { made: typeof made === 'string' && isDay(made) ? made : null, items, skipped: Object.keys(all).length - read, partial };
}

/** A file sealed before the key changed: its content, and how the key was derived then. */
export interface OtherKey {
  derivation: KeyInfo;
  sealed: { iv: string; ct: string };
}
/** The salt drawn by the collector is 16 bytes; that of a file comes from anyone. */
const SALT = /^[A-Za-z0-9+/]{11,86}={0,2}$/;
/** The derivation written in a file, held to the bounds of keyinfo.json (crypto.ts checkKeyInfo): never a
 * derivation that would freeze the device; null when it is not one. */
function derivationOf(v: unknown): KeyInfo | null {
  try {
    const info = keyInfoFields(v as KeyInfo);
    return SALT.test(info.salt) ? info : null;
  } catch {
    return null;
  }
}

/** The passphrase of that day opens the file, or null. It is not kept, and the key derived only opens: what is
 * taken back is sealed with the key in force (importRows). `derive` is injected by the tests. */
export async function openWithPhrase({ derivation, sealed }: OtherKey, phrase: string, h: Home, derive = deriveKey): Promise<Carried | { error: string } | null> {
  const key = await derive(phrase, derivation);
  let content: unknown;
  try {
    content = await openLocal<unknown>(sealed, key);
  } catch {
    return null;
  }
  return readContent(content, h.source);
}

/** A file picked by the person -> what it holds, why it is refused (French), or `OtherKey`: the passphrase of that
 * day is to be asked. Nothing is written. */
export async function openFile(text: string, h: Home): Promise<Carried | { error: string } | OtherKey> {
  if (text.length > MAX_BYTES) return { error: TOO_BIG };
  let v: Record<string, unknown> | null;
  try {
    v = obj(JSON.parse(text));
  } catch {
    return { error: 'Ce n’est pas un fichier de saisies, ou il est incomplet (téléchargement interrompu ?).' };
  }
  const format = v && own(v, 'format');
  if (typeof format === 'string' && format.startsWith('intuis-history-backup/')) return { error: 'C’est une sauvegarde chiffrée de l’historique : elle ne contient pas vos saisies. Le fichier attendu s’appelle « saisies-energie-… ».' };
  if (typeof format === 'string' && format.startsWith('intuis-history-saisies/') && format !== FORMAT) return { error: 'Ce fichier vient d’une version plus récente de l’appli : mettez l’appli à jour, puis recommencez.' };
  const iv = v && own(v, 'iv');
  const ct = v && own(v, 'ct');
  if (format !== FORMAT || typeof iv !== 'string' || typeof ct !== 'string') return { error: 'Ce n’est pas un fichier de saisies.' };
  let content: unknown;
  try {
    content = await openLocal<unknown>({ iv, ct }, h.key);
  } catch {
    const derivation = derivationOf(own(v!, 'keyinfo'));
    const now = sealParams(h.source, h.key);
    if (derivation && !(now && same(derivation, now)) && /^[A-Za-z0-9+/]{16}$/.test(iv)) return { derivation, sealed: { iv, ct } };
    return {
      error: derivation
        ? 'Ce fichier est abîmé : il a été fait avec la clé en cours, et ne s’ouvre pourtant pas. Reprenez-en une autre copie, ou refaites-le sur l’appareil d’origine.'
        : 'Ce fichier ne s’ouvre pas avec la phrase de passe en cours, et ne dit pas (ou plus) avec quelle clé il a été fait : il est abîmé. Reprenez-en une autre copie, ou refaites-le sur l’appareil d’origine.',
    };
  }
  return readContent(content, h.source);
}
export const TOO_BIG = 'Ce fichier est trop gros pour être un fichier de saisies.';

// ------------------------------------------------------------------ comparison and import
export interface Row {
  item: Item;
  /** `new`: nothing here; `differs`: to be asked; `locked`: here, but another passphrase holds it: never replaced. */
  state: 'new' | 'differs' | 'locked';
  here: string;
  there: string;
  shown: Values;
  values: Values;
}
export interface Comparison {
  rows: Row[];
  /** Same here and in the file: nothing to ask. */
  same: number;
  /** Here only: kept as they are. */
  onlyHere: string[];
}

function describe(item: Item, v: Values): string {
  const { count } = item;
  return nothing(item, v) ? 'rien' : count ? plural(count.of(v), count.one, count.many) : 'renseigné';
}

export async function compare(file: Carried, h: Home): Promise<Comparison> {
  const out: Comparison = { rows: [], same: 0, onlyHere: [] };
  for (const item of itemsOf(h.source)) {
    const values = file.items.get(item.id);
    const now = await held(item, h);
    const none = nothing(item, now.values);
    const home = values && (await item.household?.());
    if (!values || (home && !home.differs(values))) {
      if (!none || now.locked) out.onlyHere.push(item.label);
      else if (values) out.same++; // the household's version, followed here
    } else if (now.locked) out.rows.push({ item, state: 'locked', here: 'illisible avec cette phrase de passe', there: describe(item, values), shown: now.values, values });
    else if (same(item.plain?.(now.values) ?? now.values, item.plain?.(values) ?? values) && now.kept) out.same++;
    else {
      const here = describe(item, now.values);
      const part = file.partial.get(item.id);
      const there = `${describe(item, values)}${part === undefined ? '' : part ? ` (${part}, le reste est illisible)` : ' (lu en partie)'}`;
      // an old draft would hold this device on it, over a household that has moved on: asked, never by itself
      if (none && home && !home.none) out.rows.push({ item, state: 'differs', here: 'la version du foyer', there, shown: now.values, values });
      else out.rows.push({ item, state: none ? 'new' : 'differs', here: now.kept ? here : `${here}, pas enregistré`, there: here === there ? `${there}, contenu différent` : there, shown: now.values, values });
    }
  }
  return out;
}

export interface Imported {
  done: string[];
  failed: string[];
  /** Changed in another tab since the comparison was shown: left as they are, to be asked again. */
  moved: string[];
}
/** Write the chosen rows. `goOn`: false once the app is locked, or another home shown: the rest is not written. */
export async function importRows(rows: Row[], h: Home, goOn = () => true): Promise<Imported> {
  const out: Imported = { done: [], failed: [], moved: [] };
  for (const { item, state: kind, shown, values } of rows) {
    if (kind === 'locked') continue;
    if (!goOn()) {
      out.failed.push(item.label);
      continue;
    }
    if (!same((await held(item, h)).values, shown)) {
      out.moved.push(item.label);
      continue;
    }
    const got = [];
    for (const p of item.places) got.push(await p.save(h, values[p.name], shown[p.name]));
    const end = got.includes('failed') ? 'failed' : got.includes('moved') ? 'moved' : 'done';
    out[end].push(item.label);
    if (end === 'done') item.after?.(h.source);
  }
  return out;
}
