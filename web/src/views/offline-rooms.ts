// #346: the rooms « hors ligne » of the dataset shown, computed once per dataset (raw rooms, then
// the display ids of the household view), and the few words every screen uses for them. A
// radiator switched off on purpose (⚙ Mon logement: « chauffée par un poêle ») is « arrêté »:
// no alert, no estimate, and its fall stays in the comparisons as a change of heating.
import { type DayRecord, minusYears } from '../aggregate';
import { activeRooms, ds, rawDataset } from '../app';
import type { LostDays, Weather } from '../analysis';
import type { Dataset } from '../data';
import { sourceKey } from '../money';
import {
  type OfflineEstimate,
  type OfflineRun,
  type StoppedRoom,
  applyCut,
  applyStopped,
  type CompletedDays,
  completedDays,
  displayEstimate,
  displayRuns,
  estimateOffline,
  estimatedIn,
  lostRoomDays,
  longLosses,
  longLossSides,
  offlineRuns,
  offlineText,
  parseStopped,
  runIn,
  referenceUnmeasured,
  unmeasuredPhrase,
  unmeasuredReasons,
  withoutRooms,
  MIN_COMPARED_DAYS,
  readOnBoth,
  withoutIdleStops,
} from '../room-offline';
import { cutRooms } from '../panel';
import { lsKey } from '../scope';
import { fmtKwh } from '../ui';
import { currentPanel } from './panel-state';

// ------------------------------------------------------------------ stopped on purpose (foyer)
const LS = lsKey('stopped-draft');
/** #1118: the demo has its own draft. */
const draftKey = () => sourceKey(LS, (rawDataset() ?? ds)?.source ?? '');

/** The list recorded by the collection (repository variable STOPPED_ROOMS_JSON → meta). */
export const sharedStopped = (): StoppedRoom[] => parseStopped(((rawDataset() ?? ds)?.meta as { stopped_rooms?: unknown } | undefined)?.stopped_rooms);

/** This device's version, while it is not yet saved for the household (null: none). */
export function stoppedDraft(): StoppedRoom[] | null {
  try {
    const v = localStorage.getItem(draftKey());
    return v === null ? null : parseStopped(JSON.parse(v));
  } catch {
    return null;
  }
}
export function setStoppedDraft(list: StoppedRoom[] | null) {
  try {
    if (list === null) localStorage.removeItem(draftKey());
    else localStorage.setItem(draftKey(), JSON.stringify(parseStopped(list)));
  } catch {
    /* kept for this visit only: nothing to do */
  }
}
/** What the app applies: this device's draft, else the household's list. */
export const stoppedRooms = (): StoppedRoom[] => stoppedDraft() ?? sharedStopped();

// ------------------------------------------------------------------ runs and estimate
export interface OfflineInfo {
  /** Runs with the display ids. */
  runs: OfflineRun[];
  estimate: OfflineEstimate;
  /** #1000: the days without a reading of each raw room. */
  lost: LostDays;
  /** Raw runs and estimate. */
  raw: { runs: OfflineRun[]; estimate: OfflineEstimate };
}

const memo = new WeakMap<Dataset, { key: string; info: OfflineInfo }>();

/** The offline rooms of the dataset shown (cached per dataset and list of stopped rooms). */
export function offlineInfo(): OfflineInfo {
  const d = ds!;
  const stopped = stoppedRooms();
  const r = rawDataset() ?? d;
  const cut = cutRooms(currentPanel(), r.meta.rooms);
  const key = JSON.stringify([stopped, [...cut]]);
  const hit = memo.get(d);
  if (hit?.key === key) return hit.info;
  const runs = applyCut(applyStopped(offlineRuns(withoutIdleStops(r.records, stopped), r.meta.rooms, r.meta.last_day ?? ''), stopped), cut);
  const estimate = estimateOffline(r.records, runs, r.linky, r.weather);
  const info = { runs: displayRuns(runs, d.roomMap), estimate: displayEstimate(estimate, d.roomMap), lost: lostRoomDays(r.records, r.meta.last_day ?? '', stopped), raw: { runs, estimate } };
  memo.set(d, { key, info });
  return info;
}

/** The records shown with the lost days of [from, to] completed, for a total set against a grid. */
export const completedYear = (records: DayRecord[], from: string, to: string): CompletedDays => completedDays(records, offlineInfo().lost, from, to, ds!.roomMap);

/** The run of a room shown that touches [from, to], or null. */
export const offlineRun = (room: string, from: string, to: string) => runIn(offlineInfo().runs, room, from, to);

/** kWh estimated from the meter for a room shown over [from, to], or null. */
export const offlineEstimate = (room: string, from: string, to: string) => estimatedIn(offlineInfo().estimate, room, from, to);

/** « hors ligne depuis le 14 oct. 2025 · ≈ 230 kWh estimés », « arrêté depuis le … (poêle) », or ''. */
export function offlineLine(room: string, from: string, to: string): string {
  const run = offlineRun(room, from, to);
  if (!run) return '';
  if (run.stopped || run.cut) return `${offlineText(run)} · pas de données attendues`;
  const est = offlineEstimate(room, from, to);
  return `${offlineText(run)}${est !== null ? ` · ≈ ${fmtKwh(est)} estimés d’après le compteur` : ' · plus mesurée'}`;
}

/** #892: after the name of a group of the household view that is left out for some of its rooms only. */
export const PARTLY = ' (en partie)';
/** The name of a room left out, without that mark (to find its offline run). */
export const leftName = (name: string) => (name.endsWith(PARTLY) ? name.slice(0, -PARTLY.length) : name);

/** The records of [from, to] and its year-ago window without the rooms offline in either (#346). */
export function comparableRecords(records: DayRecord[], from: string, to: string): { records: DayRecord[]; left: string[] } {
  // #892: raw rooms, so that a bedroom offline leaves the group « Chambres » of the household view its
  // other bedrooms (the group was dropped whole: 22 € for 26 € on the demo). The rule of the questions and
  // of the report (longLosses), judged on the whole home: a room shown alone is never « everybody silent ».
  const out = longLosses(ds!.records, offlineInfo().lost, from, to);
  if (!out.size) return { records, left: [] };
  const names = new Map(activeRooms().map((r) => [r.id, r.name]));
  const w = withoutRooms(records, out, ds!.roomMap);
  const named = (ids: Set<string>, suffix = '') => [...ids].filter((id) => names.has(id)).map((id) => names.get(id)! + suffix);
  return { records: w.records, left: [...named(w.whole), ...named(w.partial, PARTLY)] };
}

export type LeftWhy = 'offline' | 'cut' | 'gaps' | 'lastYear';
const WHY_ORDER: LeftWhy[] = ['offline', 'cut', 'gaps', 'lastYear'];

/**
 * Why comparableRecords leaves each of its rooms out, by the name it gives: from the raw rooms and the side over
 * LOST_SHARE, so that « Chambres (en partie) » has the reason of the bedroom left out, and last year is not blamed for
 * this month. Several bedrooms: the reason that asks for something first. `since`: the first day of the outage going on.
 */
export function leftReasons(from: string, to: string): Map<string, { why: LeftWhy; since: string | null }> {
  const { now, before } = longLossSides(ds!.records, offlineInfo().lost, from, to);
  const ids = new Set([...now, ...before]);
  const nameOf = roomNameShown();
  const out = new Map<string, { why: LeftWhy; since: string | null }>();
  for (const id of ids) {
    const run = now.has(id) ? offlineInfo().raw.runs.find((r) => r.room === id && r.ongoing && !r.stopped) : undefined;
    const why: LeftWhy = !now.has(id) ? 'lastYear' : !run ? 'gaps' : run.cut ? 'cut' : 'offline';
    const since = why === 'offline' ? run!.from : null;
    const name = nameOf(id, ids);
    const had = out.get(name);
    const rank = had ? WHY_ORDER.indexOf(why) - WHY_ORDER.indexOf(had.why) : -1;
    if (rank < 0 || (rank === 0 && since && since < had!.since!)) out.set(name, { why, since });
  }
  return out;
}

/** #1054: names of the rooms cut at the panel right now, a bedroom of « Chambres » on its own too (#1182). */
export function cutNow(): Set<string> {
  const shown = new Set([...activeRooms().map((r) => r.id), ...(ds!.roomMap?.keys() ?? [])]);
  const { runs, raw } = offlineInfo();
  return new Set([...runs, ...raw.runs].filter((r) => r.cut && shown.has(r.room)).map((r) => roomNameShown()(r.room)));
}

/** Rooms shown out of reach right now (ongoing run, not switched off on purpose): the alerts. */
export function offlineNow(): { id: string; name: string; run: OfflineRun }[] {
  const names = new Map(activeRooms().map((r) => [r.id, r.name]));
  return offlineInfo()
    .runs.filter((r) => r.ongoing && !r.stopped && !r.cut && names.has(r.room))
    .map((run) => ({ id: run.room, name: names.get(run.room)!, run }));
}

/** Rooms shown switched off on purpose over [from, to] (a change of heating), with their run. */
export function stoppedIn(from: string, to: string): { id: string; name: string; run: OfflineRun }[] {
  const names = new Map(activeRooms().map((r) => [r.id, r.name]));
  return offlineInfo()
    .runs.filter((r) => r.stopped && r.to >= from && r.from <= to && names.has(r.room))
    .map((run) => ({ id: run.room, name: names.get(run.room)!, run }));
}

/** What Pièces says of each room (raw id) switched off on purpose on `day`. */
export const stoppedNotes = (day: string): Map<string, string> =>
  new Map(offlineInfo().raw.runs.filter((r) => r.stopped && r.to >= day && r.from <= day).map((r) => [r.room, offlineText(r)]));

/** Raw ids of the rooms switched off on purpose: they stay in every comparison (#346, #1182). */
export const stoppedIds = (): Set<string> => new Set(stoppedRooms().map((s) => s.room));

/** The same with the ids shown. */
export const stoppedShown = (): Set<string> => new Set(stoppedRooms().map((s) => ds!.roomMap?.get(s.room) ?? s.room));

/** The name of a room, from the id shown or the raw one: a bedroom of « Chambres » left out alone (#1182) is said
 * « Chambres (en partie) », as when it is silent for long: this view does not follow the bedrooms one by one.
 * `out`: all the rooms left out with it; « Chambres » when no bedroom is kept (#1190). */
export function roomNameShown(): (id: string, out?: ReadonlySet<string>) => string {
  const name = new Map([...(rawDataset() ?? ds!).meta.rooms, ...activeRooms()].map((r) => [r.id, r.name]));
  return (id, out) => {
    const group = ds!.roomMap?.get(id);
    if (!group || group === id || !name.has(group)) return name.get(id) ?? id;
    return name.get(group)! + (out && withoutRooms(ds!.records, new Set(out), ds!.roomMap).whole.has(group) ? '' : PARTLY);
  };
}

/** The raw rooms of `reasons` out of `records`, the ids shown left out entirely, the names and the sentence that says so (#570). */
function leftOutOf(records: DayRecord[], reasons: Map<string, string | null>): { records: DayRecord[]; ids: Set<string>; names: string[]; phrase: string } {
  const out = new Set(reasons.keys());
  const { records: kept, whole: ids } = withoutRooms(records, out, ds!.roomMap);
  if (!out.size) return { records, ids, names: [], phrase: '' };
  const nameOf = roomNameShown();
  return {
    records: kept,
    ids,
    names: [...new Set([...out].map((id) => nameOf(id, out)))].sort((a, b) => a.localeCompare(b, 'fr')),
    phrase: unmeasuredPhrase(reasons, nameOf),
  };
}

/**
 * #570: the rooms shown left out of a comparison of [from, to] with [prevFrom, prevTo] because one
 * side has no reading of them (unmeasuredReasons: the water heater missing all year, a radiator
 * added since), the records without them, and the sentence that names them.
 */
export const measuredOnBoth = (records: DayRecord[], from: string, to: string, prevFrom: string, prevTo: string) =>
  leftOutOf(records, unmeasuredReasons(records, from, to, prevFrom, prevTo, stoppedIds()));

/** #570: the same over every reference window of a verdict of [from, to] (referenceUnmeasured). */
export const referenceLeftOut = (records: DayRecord[], from: string, to: string) => leftOutOf(records, referenceUnmeasured(records, from, to, stoppedIds()));

export interface ComparedYears extends ReturnType<typeof leftOutOf> {
  /** The weather of the days compared. */
  weather: Weather | null;
  /** The days, of either side, left out of both. */
  cut: Set<string>;
  /** « comparaison sur les 326 jours relevés les deux années », or ''. */
  days: string;
}

/**
 * #1027: [from, to] against the same days `years` earlier, for the yearly report, « Année par année » and
 * the seasons: without the rooms measured on one side only (measuredOnBoth), nor those silent for long, on
 * the days read on both sides (readOnBoth). Nothing left to compare under MIN_COMPARED_DAYS.
 */
export function comparedYears(all: DayRecord[], from: string, to: string, years = 1): ComparedYears {
  const both = measuredOnBoth(all, from, to, minusYears(from, years), minusYears(to, years));
  const r = readOnBoth(both.records, offlineInfo().lost, from, to, years);
  const nameOf = roomNameShown();
  const silent = withoutRooms(both.records, r.silent, ds!.roomMap);
  const gone = [...[...silent.whole].map((id) => nameOf(id)), ...[...silent.partial].map((id) => nameOf(id) + PARTLY)];
  const n = [...r.cut].filter((d) => d >= from && d <= to).length;
  const enough = !r.cut.size || r.days >= MIN_COMPARED_DAYS; // the first days of January are few, not missing
  const w = ds!.weather;
  return {
    records: enough ? r.records : [],
    ids: new Set([...both.ids, ...silent.whole]),
    names: [...both.names, ...gone].sort((a, b) => a.localeCompare(b, 'fr')),
    phrase: [both.phrase, gone.length ? `hors ${gone.join(', ')} : trop de jours sans relevé` : ''].filter(Boolean).join(' · '),
    weather: w && r.cut.size ? new Map([...w].filter(([d]) => !r.cut.has(d))) : (w ?? null),
    cut: r.cut,
    days: !n ? '' : enough ? `comparaison sur les ${r.days} jours relevés les deux années` : 'trop peu de jours relevés les deux années pour comparer',
  };
}
