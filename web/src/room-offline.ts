// #346: rooms whose radiator (or water heater) no longer sends anything to Intuis. Their days are
// missing (not 0): left alone, the app would show 0 kWh or a fall « vs l'an dernier » that is
// only a missing measure. Pure functions, no DOM (room-offline.test.ts):
//   - offlineRuns: the runs of 2 days or more (48 h) without a reading while the other rooms
//     have theirs, ongoing or over;
//   - estimateOffline: their share estimated from the meter, Linky − the rooms still measured −
//     the usual « autres usages », marked « estimée » wherever it is shown;
//   - longLosses: the rooms left out of a comparison with last year because one of the two
//     periods has days without reading;
//   - stopped rooms: a radiator switched off ON PURPOSE (a stove heats the room…), declared in
//     ⚙ Mon logement: « arrêté depuis le … (poêle) », no alert, no estimate (a stove uses next to
//     no electricity), and its fall is a change of heating, not « vos réglages ».
import { type Category, type DayRecord, addDays, minusYears, pairOf, rawRecords } from './aggregate';
import { uncertainDays } from './checks';
import { type LostDays, type Weather, dju, linearFit, referenceWindows } from './analysis';
import { andList, dayShort } from './glossary';
import { WOOD_ROOM } from './wood';

/** 48 h without a daily reading make a room « hors ligne » (alert of the collection as well). */
export const OFFLINE_MIN_DAYS = 2;

export interface OfflineRun {
  /** Room id (raw, or the display id once mapped by displayRuns). */
  room: string;
  /** First and last day without a reading. */
  from: string;
  to: string;
  /** Days without a reading in the run (days where no room had any are not counted). */
  days: number;
  /** Still without a reading on the last day of the archive. */
  ongoing: boolean;
  /** Switched off on purpose (⚙ Mon logement), not out of reach. */
  stopped?: StoppedRoom;
  /** #1054: its circuit is noted off at the electrical panel (⚙ Mon logement): not « hors ligne ». */
  cut?: boolean;
}

/** #1054: the ongoing runs of the rooms cut at the panel (panel.ts cutRooms); a run over keeps its cause unknown. */
export const applyCut = (runs: OfflineRun[], cut: ReadonlySet<string>): OfflineRun[] =>
  cut.size ? runs.map((r) => (r.ongoing && !r.stopped && cut.has(r.room) ? { ...r, cut: true } : r)) : runs;

// ------------------------------------------------------------------ stopped on purpose
// The keys are checked by the collector as well (collector/devices.py STOPPED_REASONS): one list,
// held in agreement by tests/test_donnees_v15.py (AGENTS.md §5).
export type StopReason = 'poele' | 'retires' | 'autre-chauffage' | 'inoccupee' | 'autre';
export const STOP_REASONS: Record<StopReason, string> = {
  poele: 'Chauffée par un poêle (bois, granulés)',
  // #440: the radiators were taken down; the room is heated otherwise (a stove…)
  retires: 'Radiateurs retirés (chauffée autrement)',
  'autre-chauffage': 'Chauffée autrement (sans électricité)',
  inoccupee: 'Pièce inoccupée, non chauffée',
  autre: 'Autre raison',
};
/** In parentheses after « arrêté depuis le … ». */
const STOP_SHORT: Record<StopReason, string> = { poele: 'poêle', retires: 'radiateurs retirés', 'autre-chauffage': 'autre chauffage', inoccupee: 'inoccupée', autre: '' };

export interface StoppedRoom {
  room: string;
  /** First day switched off. */
  from: string;
  reason: StopReason;
  /** Free text of the owner (« chauffé par un poêle à granulés »), 60 characters at most. */
  label: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** The list kept in the meta (STOPPED_ROOMS_JSON) or on this device, cleaned (never trusted). */
export function parseStopped(v: unknown): StoppedRoom[] {
  if (!Array.isArray(v)) return [];
  const out = new Map<string, StoppedRoom>();
  for (const x of v as Partial<StoppedRoom>[]) {
    if (!x || typeof x.room !== 'string' || !x.room || x.room.length > 64 || typeof x.from !== 'string' || !DAY_RE.test(x.from)) continue;
    // #359: own keys only (`in` also accepts « constructor », « __proto__ »…)
    const reason = (typeof x.reason === 'string' && Object.hasOwn(STOP_REASONS, x.reason) ? x.reason : 'autre') as StopReason;
    out.set(x.room, { room: x.room, from: x.from, reason, label: typeof x.label === 'string' ? x.label.slice(0, 60) : '' });
  }
  return [...out.values()].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.room.localeCompare(b.room)));
}
/** Value of the repository variable STOPPED_ROOMS_JSON. */
export const stoppedJson = (list: StoppedRoom[]) => JSON.stringify(parseStopped(list));

/**
 * #440, #433: a room heated by the stove: declared « chauffée par un poêle », or « radiateurs
 * retirés » when wood is bought (the radiators taken down, the stove heats the room). The one
 * rule for every screen that names the stove's room or counts its wood (AGENTS.md §5).
 */
export const stoveHeated = (s: Pick<StoppedRoom, 'reason'>, woodBought: boolean) => s.reason === 'poele' || (woodBought && s.reason === 'retires');

/** « poêle », « inoccupée »… (empty for « autre »). */
export const stopShort = (s: Pick<StoppedRoom, 'reason'>) => STOP_SHORT[s.reason] ?? '';

/**
 * #440: the one rule for the alerts of the modules of a room switched off on purpose, whatever the
 * reason (poêle, radiateurs retirés…): from the declared day on, its modules raise nothing (not
 * answering, firmware, offline hours); the days before keep their alerts. The declaration of the
 * room on `day`, or undefined. Same rule in the collector (collector/devices.py stopped_on).
 */
export function stoppedOn<S extends { room: string; from: string }>(stopped: readonly S[] | undefined, room: string | undefined, day: string): S | undefined {
  if (!room || !stopped) return undefined;
  const s = stopped.find((x) => x.room === room);
  return s && s.from <= day ? s : undefined;
}

/**
 * The runs with the rooms switched off on purpose: from the declared day on, a run is « arrêté »
 * (stopped), not « hors ligne »; the days before it, if 2 or more, stay a room out of reach.
 */
export function applyStopped(runs: OfflineRun[], stopped: StoppedRoom[], minDays = OFFLINE_MIN_DAYS): OfflineRun[] {
  if (!stopped.length) return runs;
  const by = new Map(stopped.map((x) => [x.room, x]));
  const out: OfflineRun[] = [];
  const span = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  for (const r of runs) {
    const st = by.get(r.room);
    if (!st || r.to < st.from) {
      out.push(r);
      continue;
    }
    if (r.from < st.from) {
      const to = addDays(st.from, -1);
      if (span(r.from, to) >= minDays) out.push({ ...r, to, days: span(r.from, to), ongoing: false });
    }
    const from = r.from > st.from ? r.from : st.from;
    out.push({ ...r, from, days: span(from, r.to), stopped: st });
  }
  return out;
}

const HEATED_AGAIN = 7;
/** Days a radiator may still heat after the day declared: that day is often an approximate one. */
const STOP_SLACK = 21;
/**
 * A radiator switched off on purpose may still send its days, at 0: from its last heated day on they
 * are no reading, so that every screen says the same stop. One heated again since (HEATED_AGAIN days or
 * more after a pause as long: the declaration was forgotten) keeps its days, or two mild days would say « arrêté » again.
 */
export function withoutIdleStops(records: DayRecord[], stopped: StoppedRoom[]): DayRecord[] {
  if (!stopped.length) return records;
  const idle = new Map(stopped.map((s) => [s.room, addDays(s.from, -1)])); // the last day kept
  for (const s of stopped) {
    const days = [...new Set(records.filter((r) => r.room === s.room && r.kwh > 0 && r.day >= s.from).map((r) => r.day))].sort();
    let again = 0; // heated days since a real pause, or well after the day declared, which may be early
    for (const d of days) {
      if (again || d > addDays(idle.get(s.room)!, HEATED_AGAIN) || d > addDays(s.from, STOP_SLACK)) again++;
      idle.set(s.room, d);
    }
    if (again >= HEATED_AGAIN) idle.delete(s.room);
  }
  return records.filter((r) => r.day <= (idle.get(r.room) ?? '9'));
}

/**
 * Runs of OFFLINE_MIN_DAYS days or more where a room had no reading while at least one other
 * room had one. A room is followed from its first reading on; the days lost for every room
 * (Intuis returned nothing) are a gap of the source, not a room offline, and are skipped.
 */
export function offlineRuns(records: DayRecord[], rooms: { id: string; category: string }[], last: string, minDays = OFFLINE_MIN_DAYS): OfflineRun[] {
  const followed = new Set(rooms.filter((r) => r.category !== 'ignore').map((r) => r.id));
  const byRoom = new Map<string, Set<string>>();
  const any = new Set<string>();
  for (const r of records) {
    if (!followed.has(r.room) || r.day > last) continue;
    (byRoom.get(r.room) ?? byRoom.set(r.room, new Set()).get(r.room)!).add(r.day);
    any.add(r.day);
  }
  if (byRoom.size < 2) return [];
  const days = [...any].sort();
  const out: OfflineRun[] = [];
  for (const [room, have] of byRoom) {
    const first = [...have].reduce((a, b) => (a < b ? a : b));
    let run: OfflineRun | null = null;
    const close = () => {
      if (run && run.days >= minDays) out.push(run);
      run = null;
    };
    for (const d of days) {
      if (d < first) continue;
      if (have.has(d)) {
        close();
        continue;
      }
      if (run) (run.to = d), run.days++;
      else run = { room, from: d, to: d, days: 1, ongoing: false };
    }
    if (run) (run as OfflineRun).ongoing = (run as OfflineRun).to === days[days.length - 1];
    close();
  }
  return out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.room.localeCompare(b.room)));
}

/** The runs with display ids (household view: a bedroom offline makes « Chambres » offline). */
export function displayRuns(runs: OfflineRun[], roomMap?: Map<string, string>): OfflineRun[] {
  return roomMap?.size ? runs.map((r) => ({ ...r, room: roomMap.get(r.room) ?? r.room })) : runs;
}

/** Days of [from, to] a room was offline (its runs cut to the window). */
export function offlineDaysIn(runs: OfflineRun[], room: string, from: string, to: string): number {
  let n = 0;
  for (const r of runs) {
    if (r.room !== room || r.to < from || r.from > to) continue;
    const a = r.from > from ? r.from : from;
    const b = r.to < to ? r.to : to;
    n += Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  }
  return n;
}

/** The run of a room that touches [from, to] (the latest), or null. */
export function runIn(runs: OfflineRun[], room: string, from: string, to: string): OfflineRun | null {
  let out: OfflineRun | null = null;
  for (const r of runs) if (r.room === room && r.to >= from && r.from <= to && (!out || r.from > out.from)) out = r;
  return out;
}

/**
 * #461: the first day of a run as said to the owner. A room switched off on purpose is « arrêté »
 * from the day DECLARED, not from its first day without reading: a room whose radiators were
 * taken down on 1 July may still have sent readings until October (applyStopped keeps the run's
 * own `from`, the silent days, for the counts). The one rule for every text (AGENTS.md §5).
 */
export const runStart = (run: Pick<OfflineRun, 'from' | 'stopped'>) => run.stopped?.from ?? run.from;

/**
 * #461: the last day with a reading of a room switched off on purpose, when it is after the day
 * declared (said in complement: « dernière donnée le … »); null otherwise.
 */
export const lastReadingAfterStop = (run: Pick<OfflineRun, 'from' | 'stopped'>): string | null =>
  run.stopped && run.from > run.stopped.from ? addDays(run.from, -1) : null;

/**
 * « hors ligne depuis le 14 oct. 2025 », « hors ligne du 4 au 17 nov. 2024 »; a room switched off
 * on purpose: « arrêté depuis le 14 oct. 2025 (poêle) », from the day declared (#461).
 */
export function offlineText(run: Pick<OfflineRun, 'from' | 'to' | 'ongoing' | 'stopped' | 'cut'>, withYear = true): string {
  const what = run.stopped ? 'arrêté' : run.cut ? 'coupée au tableau' : 'hors ligne';
  const why = run.stopped && stopShort(run.stopped) ? ` (${stopShort(run.stopped)})` : '';
  const from = runStart(run);
  if (run.ongoing) return `${what} depuis le ${dayShort(from, withYear)}${why}`;
  const sameYear = from.slice(0, 4) === run.to.slice(0, 4);
  return `${what} du ${dayShort(from, !sameYear)} au ${dayShort(run.to, true)}${why}`;
}

/** #1000: share of a period a room may be without a reading and still be compared, on the days it has. */
export const LOST_SHARE = 0.1;

/**
 * #1000, #1001: the days without a reading of each raw room, from its first one to `last` — a room out
 * of reach, or every room on a day the source returned nothing (offlineRuns skips those: no room is
 * offline then, but the day is missing all the same). A room switched off on purpose loses nothing from
 * the day declared; the stove's wood is no device read.
 */
export function lostRoomDays(records: DayRecord[], last: string, stopped: Pick<StoppedRoom, 'room' | 'from'>[] = []): LostDays {
  const have = new Map<string, Set<string>>();
  for (const r of rawRecords(records)) if (r.room !== WOOD_ROOM) (have.get(r.room) ?? have.set(r.room, new Set()).get(r.room)!).add(r.day);
  const out: LostDays = new Map();
  for (const [room, days] of have) {
    const stop = stopped.find((s) => s.room === room)?.from;
    const end = stop && stop <= last ? addDays(stop, -1) : last;
    const lost = new Set<string>();
    for (let d = [...days].reduce((a, b) => (a < b ? a : b)); d <= end; d = addDays(d, 1)) if (!days.has(d)) lost.add(d);
    if (lost.size) out.set(room, lost);
  }
  return out;
}

/**
 * The records of [from, to] and of the same days a year earlier that have their pair: a room's day lost
 * on one side is taken out of the other, so that both sides count the same days.
 */
export function pairedRecords(records: DayRecord[], from: string, to: string, known: LostDays): DayRecord[] {
  const lost = lostFromStart(records, known, minusYears(from), minusYears(to));
  const drop = new Map<string, Set<string>>();
  for (const [room, days] of lost) {
    const out = new Set<string>();
    for (const d of days) if (d >= minusYears(from) && d <= minusYears(to)) out.add(d);
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const pair = pairOf(d);
      if (!pair) continue;
      if (days.has(d)) out.add(pair);
      else if (out.has(pair)) out.add(d);
    }
    if (out.size) drop.set(room, out);
  }
  if (!drop.size) return records;
  const keeps = (r: { room: string }, day: string) => !drop.get(r.room)?.has(day);
  return records.flatMap((r) => {
    if (!r.parts) return keeps(r, r.day) ? [r] : [];
    const parts = r.parts.filter((p) => keeps(p, r.day)); // the group of the household view keeps its other bedrooms
    return parts.length === r.parts.length ? [r] : parts.length ? [{ ...r, kwh: parts.reduce((n, p) => n + p.kwh, 0), parts }] : [];
  });
}

/** The days of [from, to] on which one of the rooms read in it at least has no reading (a room gone for good loses none). */
export function lostDaysIn(records: DayRecord[], lost: LostDays, from: string, to: string): Set<string> {
  return lostDaysOf(roomsRead(records, [from, to]), lost, from, to);
}

/** The raw rooms read in one of the periods at least. */
function roomsRead(records: DayRecord[], ...periods: [string, string][]): Set<string> {
  return new Set(rawRecords(records.filter((r) => periods.some(([f, t]) => r.day >= f && r.day <= t))).map((r) => r.room));
}

function lostDaysOf(rooms: Set<string>, lost: LostDays, from: string, to: string): Set<string> {
  const days = new Set<string>();
  for (const [room, gone] of lost) if (rooms.has(room)) for (const d of gone) if (d >= from && d <= to) days.add(d);
  return days;
}

/** The days of [from, to] on which no device was read (the collection stopped: no room is « offline » then). */
export function unreadDays(records: DayRecord[], from: string, to: string): Set<string> {
  const read = new Set<string>();
  for (const r of records) if (r.room !== WOOD_ROOM && r.day >= from && r.day <= to) read.add(r.day);
  const out = new Set<string>();
  if (read.size) for (let d = from; d <= to; d = addDays(d, 1)) if (!read.has(d)) out.add(d);
  return out;
}

/**
 * The raw rooms read in [from, to] or a year earlier but silent, on their own, for more than LOST_SHARE
 * of either: out of a comparison, and named (#346: a room no longer measured is not « en baisse »). Below
 * it the room stays and only its lost days go: two weeks offline a year ago took whole rooms out of
 * « 12 mois », which then said +22 % where « Année » said −4 %. The days nobody was read are no fault of a
 * room: they leave both sides. One switched off on purpose loses no day: its fall is real.
 */
export function longLosses(records: DayRecord[], lost: LostDays, from: string, to: string, years = 1): Set<string> {
  const { now, before } = longLossSides(records, lost, from, to, years);
  return new Set([...now, ...before]);
}

/** longLosses, with the side that takes each room out: [from, to], or the same days `years` earlier (a room may be in both). */
export function longLossSides(records: DayRecord[], lost: LostDays, from: string, to: string, years = 1): { now: Set<string>; before: Set<string> } {
  const sides = ([[from, to], [minusYears(from, years), minusYears(to, years)]] as const).map(([f, t]) => {
    const out = new Set<string>();
    const nobody = unreadDays(records, f, t);
    const span = Math.round((Date.parse(t) - Date.parse(f)) / 86400000) + 1;
    for (const [room, days] of lost) if ([...days].filter((d) => d >= f && d <= t && !nobody.has(d)).length > LOST_SHARE * span) out.add(room);
    return out;
  });
  if (!sides.some((s) => s.size)) return { now: sides[0], before: sides[1] };
  const seen = roomsRead(records, [from, to], [minusYears(from, years), minusYears(to, years)]);
  const [now, before] = sides.map((s) => new Set([...s].filter((room) => seen.has(room))));
  return { now, before };
}

/** #998: fewer days read in both periods than this: no comparison. */
export const MIN_COMPARED_DAYS = 7;

export interface ReadOnBoth {
  /** The records compared: without the rooms silent for long nor the days cut. */
  records: DayRecord[];
  /** The rooms (raw ids) silent on their own for more than LOST_SHARE of a side: out of both. */
  silent: Set<string>;
  /** The days, of either side, out of both: one of the rooms compared has no reading on them. */
  cut: Set<string>;
  /** The days of [from, to] left to compare. */
  days: number;
}

/**
 * The one rule of a comparison of [from, to] with the same days `years` earlier when days are lost: a day
 * without a reading is unknown, never 0. Its twin in the collector: review.not_compared (#1024).
 */
export function readOnBoth(records: DayRecord[], known: LostDays, from: string, to: string, years = 1): ReadOnBoth {
  const [pf, pt] = [minusYears(from, years), minusYears(to, years)];
  // no earlier year at all: nothing is compared, so nothing leaves
  if (!records.some((r) => r.room !== WOOD_ROOM && r.day <= pt)) known = new Map();
  const lost = lostFromStart(records, known, pf, pt);
  const silent = longLosses(records, lost, from, to, years);
  const kept = withoutRooms(records, silent).records;
  // the rooms read on either side: one switched off on purpose, silent some days before its stop, did not use 0
  const rooms = roomsRead(kept, [from, to], [pf, pt]);
  const [goneNow, goneBefore] = [lostDaysOf(rooms, lost, from, to), lostDaysOf(rooms, lost, pf, pt)];
  const cut = new Set<string>(goneBefore); // a February 29th lost a year earlier has no pair: it goes alone
  let days = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const pair = pairOf(d, years); // February 29th: none
    if (goneNow.has(d) || (pair && goneBefore.has(pair))) {
      cut.add(d);
      if (pair) cut.add(pair);
    } else days++;
  }
  return { records: cut.size ? kept.filter((r) => !cut.has(r.day)) : kept, silent, cut, days };
}

/**
 * The days lost, with those of [from, to] before the first reading of each room: an archive
 * started on 20 November has no first half of November, it did not use 0 kWh (lostRoomDays starts at
 * the first reading, for the screens that say which days are missing).
 */
function lostFromStart(records: DayRecord[], lost: LostDays, from: string, to: string): LostDays {
  const first = new Map<string, string>();
  for (const r of rawRecords(records)) if (r.room !== WOOD_ROOM && !(first.get(r.room)! <= r.day)) first.set(r.room, r.day);
  let out: Map<string, Set<string>> | null = null;
  if (![...first.values()].some((d) => d <= to)) return lost; // no earlier year at all: nothing is compared
  for (const [room, start] of first) {
    if (start <= from) continue;
    out ??= new Map(lost);
    const days = new Set(lost.get(room));
    // up to its first reading, even after `to`
    for (let d = from; d < start; d = addDays(d, 1)) days.add(d);
    out.set(room, days);
  }
  return out ?? lost;
}

const SIDE_DAYS = 7;

/**
 * The records completed for a projection: each day of [from, to] a room lost gets the mean of its nearest
 * readings, up to a week on either side. The days to come are taken from the earlier years: a hole there is
 * no saving to come (a February unread a year ago made the year-end +34 %). Never shown as a reading.
 */
export function withLostDays(records: DayRecord[], lost: LostDays, from: string, to: string): DayRecord[] {
  const wanted = new Map([...lost].map(([room, days]) => [room, [...days].filter((d) => d >= from && d <= to)] as const).filter(([, days]) => days.length));
  if (!wanted.size) return records;
  const read = new Map<string, DayRecord[]>();
  for (const r of rawRecords(records)) if (wanted.has(r.room)) (read.get(r.room) ?? read.set(r.room, []).get(r.room)!).push(r);
  const out = [...records];
  for (const [room, rs] of read) {
    rs.sort((a, b) => (a.day < b.day ? -1 : 1));
    for (const day of wanted.get(room)!) {
      const i = rs.findIndex((r) => r.day > day);
      const at = i < 0 ? rs.length : i;
      const near = [...rs.slice(Math.max(0, at - SIDE_DAYS), at), ...rs.slice(at, at + SIDE_DAYS)];
      out.push({ day, room, cat: rs[0].cat, kwh: near.reduce((s, r) => s + r.kwh, 0) / near.length });
    }
  }
  return out;
}

/**
 * The days a before / after per degree day leaves out: one of the rooms counted is lost, the home seems to
 * heat less. A room still read on or after `mark` (the date compared) is out of reach whenever it is
 * silent, today included; one whose last reading is before `mark` was taken away: only its holes count, the
 * radiator replaced by the works is what is compared. `lost`: lostRoomDays, which a declared stop empties.
 */
export function holeDays(records: DayRecord[], lost: LostDays, mark: string | null): Set<string> {
  const last = new Map<string, string>();
  for (const r of rawRecords(records)) if (r.day > (last.get(r.room) ?? '')) last.set(r.room, r.day);
  const out = new Set<string>();
  for (const [room, end] of last) for (const d of lost.get(room) ?? []) if (d < end || (mark !== null && end >= mark)) out.add(d);
  return out;
}

/** « 45 jours écartés : une pièce y manquait de relevé », or ''. */
export const holeText = (days: number) => (days ? `${days} jour${days > 1 ? 's' : ''} écarté${days > 1 ? 's' : ''} : le relevé d’une pièce y manque` : '');

/** Share of estimated kWh above which a total « of the year » grades nothing. */
export const MAX_ESTIMATED = 1 / 3;

/** Longest hole its neighbours can stand for, in days: past a season, they say another season (as solar.ts). */
export const MAX_HOLE = 92;

export interface CompletedDays {
  /** The records, each lost day of a room read in the period added at the mean of its nearest readings. */
  records: DayRecord[];
  /** The days of [from, to] on which at least one room is lost: estimated, or left out when its hole is too long. */
  dates: Set<string>;
  /** Too much is estimated, or a hole is too long to be: the total grades nothing. */
  tooMany: boolean;
}

/** The days of `lost` that belong to a run longer than MAX_HOLE. */
function inLongHoles(lost: Set<string>): Set<string> {
  const out = new Set<string>();
  let run: string[] = [];
  for (const day of [...lost].sort()) {
    if (run.length && addDays(run[run.length - 1], 1) !== day) run = [];
    run.push(day);
    if (run.length > MAX_HOLE) for (const d of run.length === MAX_HOLE + 1 ? run : [day]) out.add(d);
  }
  return out;
}

/**
 * [from, to] whole, for a figure that is a TOTAL set against a grid (kWh/m² a year): six winter weeks lost
 * would give the home a better letter. A room not read at all in the period is not invented, nor is a hole
 * longer than MAX_HOLE: a bedroom silent since March would heat all summer as in March.
 * `roomMap`: raw room → room shown (grouped bedrooms).
 */
export function completedDays(records: DayRecord[], lost: LostDays, from: string, to: string, roomMap?: Map<string, string>): CompletedDays {
  const inside = (r: { day: string }) => r.day >= from && r.day <= to;
  const read = new Set(rawRecords(records).filter(inside).map((r) => r.room));
  const dates = new Set<string>();
  const short: LostDays = new Map();
  let long = false;
  for (const [room, days] of lost) {
    if (!read.has(room)) continue;
    const within = new Set([...days].filter((day) => inside({ day }))); // eleven days of a hole of a year: eleven days
    const skip = inLongHoles(within);
    const fill = new Set<string>();
    for (const day of within) {
      dates.add(day);
      if (skip.has(day)) long = true;
      else fill.add(day);
    }
    if (fill.size) short.set(room, fill);
  }
  const added = withLostDays(records, short, from, to).slice(records.length);
  if (!added.length) return { records, dates, tooMany: long };
  const kwh = (rs: DayRecord[]) => rs.reduce((s, r) => s + r.kwh, 0);
  const estimated = kwh(added);
  return {
    records: [...records, ...added.map((r) => ({ ...r, room: roomMap?.get(r.room) ?? r.room }))],
    dates,
    tooMany: long || estimated > MAX_ESTIMATED * (estimated + kwh(records.filter((r) => r.room !== WOOD_ROOM && inside(r)))),
  };
}

/** « 45 jours sans relevé, estimés d’après les jours voisins » (« trop pour les estimer tous »), or ''. */
export function completedText({ dates, tooMany }: Pick<CompletedDays, 'dates' | 'tooMany'>): string {
  const n = dates.size;
  if (!n) return '';
  const s = n > 1 ? 's' : '';
  return `${n} jour${s} sans relevé, ${tooMany ? 'trop pour un total sûr' : `estimé${s} d’après les jours voisins`}`;
}

/** « 14 jours sans relevé : l’attendu ne compte que les jours relevés », or '' (one sentence for every verdict). */
export const lostText = (days: number) => (days ? `${days} jour${days > 1 ? 's' : ''} sans relevé\u00a0: l’attendu ne compte que les jours relevés` : '');

/**
 * #892: the records without the rooms in `out` (raw ids). A group of the household view is not
 * dropped for one of its bedrooms: it keeps the others (`parts`), so that grouping the bedrooms
 * never changes a total. `whole`: the display ids left out entirely; `partial`: the groups that
 * lost some of their rooms only.
 */
export function withoutRooms(records: DayRecord[], out: Set<string>, roomMap?: Map<string, string>): { records: DayRecord[]; partial: Set<string>; whole: Set<string> } {
  const partial = new Set<string>();
  const whole = new Set<string>();
  if (!out.size) return { records, partial, whole };
  const kept: DayRecord[] = [];
  for (const r of records) {
    if (!r.parts) {
      if (!out.has(r.room)) kept.push(r);
      continue;
    }
    const parts = r.parts.filter((p) => !out.has(p.room));
    if (parts.length === r.parts.length) kept.push(r);
    else if (parts.length) kept.push({ ...r, kwh: parts.reduce((n, p) => n + p.kwh, 0), parts });
  }
  // named from `out`, not from the records: a room offline for the whole window has none
  for (const id of out) {
    const shown = roomMap?.get(id) ?? id;
    if (shown === id || !kept.some((r) => r.room === shown)) whole.add(shown);
    else partial.add(shown);
  }
  return { records: kept, partial, whole };
}

// ------------------------------------------------------------------ measured on both sides (#570)
/**
 * #570: « non mesuré » over [from, to]: the records of one device (or one usage) exist in the
 * archive but none falls in the window — the water heater over all of 2024 on a real account. It is
 * never 0. The one definition of it: the « non mesuré » cells of « Année par année » and of the
 * annual report, and unmeasuredRooms below, all ask this.
 */
export const unmeasuredIn = (records: DayRecord[], from: string, to: string): boolean => records.length > 0 && !records.some((r) => r.day >= from && r.day <= to);

/**
 * #580: what makes a total of [from, to] « incomplet », counted once: the usages of `cats` without
 * any reading there (unmeasuredIn: their cell already says « non mesuré »), and the days without
 * any reading of the usages that were measured (uncertainDays, the estimated days left in: the
 * total holds them). A usage not measured at all no longer makes every day of the window « missing »
 * (366 for the water heater of 2024, next to « 45 jours » for what the change compares).
 */
export function incompleteParts(records: DayRecord[], from: string, to: string, cats: Category[]): { unmeasured: Category[]; days: number } {
  records = records.filter((r) => r.room !== WOOD_ROOM); // the stove's wood is no device read
  const unmeasured = cats.filter((c) => unmeasuredIn(records.filter((r) => r.cat === c), from, to));
  const measured = records.filter((r) => !unmeasured.includes(r.cat));
  return { unmeasured, days: uncertainDays(measured, new Set(), from, to).size };
}

/**
 * #570: the rooms (water heater included) measured on one side of a comparison of [from, to] with
 * [prevFrom, prevTo] and not on the other, each with its reason:
 *   - null: no reading at all in one of the two windows (unmeasuredIn);
 *   - a day: its first reading, after the start of the earlier window (a radiator added since: it
 *     was not counted all along). « The start » is the later of `prevFrom` and the household's
 *     first day of data, so that a room read from the first day is never « added ».
 * Comparing with them makes a rise, or a fall, out of a measure that does not exist: they are left
 * out of BOTH sides and named, never the whole period. The rooms of `keep` stay when they have an
 * earlier year: a radiator switched off on purpose is a change of heating (#346), its fall is real; one
 * added since has nothing to fall from, stopped or not. Day records that are no
 * room (the stove's wood, WOOD_ROOM) stay too. One rule for every comparison of two periods.
 * #1182: judged on the raw rooms, a bedroom of « Chambres » on its own: `keep` and the ids returned are
 * raw ones, taken out with withoutRooms.
 */
export function unmeasuredReasons(records: DayRecord[], from: string, to: string, prevFrom: string, prevTo: string, keep: Set<string> = new Set()): Map<string, string | null> {
  const byRoom = new Map<string, DayRecord[]>();
  let dataFirst = '';
  for (const r of rawRecords(records)) {
    if (r.room === WOOD_ROOM) continue;
    if (!dataFirst || r.day < dataFirst) dataFirst = r.day;
    (byRoom.get(r.room) ?? byRoom.set(r.room, []).get(r.room)!).push(r);
  }
  const start = prevFrom > dataFirst ? prevFrom : dataFirst;
  const out = new Map<string, string | null>();
  for (const [room, rs] of byRoom) {
    const now = !unmeasuredIn(rs, from, to);
    const prev = !unmeasuredIn(rs, prevFrom, prevTo);
    if (!now && !prev) continue; // not in the comparison at all
    const first = rs.reduce((a, r) => (r.day < a ? r.day : a), rs[0].day);
    if (first > start) out.set(room, first);
    else if ((!now || !prev) && !keep.has(room)) out.set(room, null);
  }
  return out;
}

/** The rooms of unmeasuredReasons. */
export const unmeasuredRooms = (records: DayRecord[], from: string, to: string, prevFrom: string, prevTo: string, keep: Set<string> = new Set()): Set<string> =>
  new Set(unmeasuredReasons(records, from, to, prevFrom, prevTo, keep).keys());

/**
 * #570: the rooms left out of a verdict of [from, to] (Accueil, « Ce mois est-il normal ? »): those
 * not measured on both sides of any of its reference windows (verdict's referenceWindows). The
 * room goes, not the reference year.
 */
export function referenceUnmeasured(records: DayRecord[], from: string, to: string, keep: Set<string> = new Set()): Map<string, string | null> {
  const first = records.reduce((a, r) => (r.room !== WOOD_ROOM && (!a || r.day < a) ? r.day : a), '');
  const out = new Map<string, string | null>();
  for (const w of referenceWindows(from, to, first)) {
    // a year nothing was read is no reference (verdict drops it): no room is to blame for it
    if (!records.some((r) => r.room !== WOOD_ROOM && r.day >= w.f && r.day <= w.t)) continue;
    for (const [room, why] of unmeasuredReasons(records, from, to, w.f, w.t, keep)) if (!out.has(room) || why) out.set(room, why);
  }
  return out;
}

/**
 * « hors Bureau (ajouté le 20 oct. 2025) et Chauffe-eau (sans relevé sur l’une des périodes
 * comparées) », or '' — the one sentence for the rooms of unmeasuredReasons (`name` of each id, told
 * all the rooms left out: a group whose every bedroom is out is named whole, once, #1190).
 */
export function unmeasuredPhrase(reasons: Map<string, string | null>, name: (id: string, out: ReadonlySet<string>) => string, out: ReadonlySet<string> = new Set(reasons.keys())): string {
  if (!reasons.size) return '';
  const items = [...reasons]
    .map(([id, added]) => ({ n: name(id, out), added }))
    .sort((a, b) => a.n.localeCompare(b.n, 'fr'))
    .map(({ n, added }) => `${n} (${added ? `ajouté le ${dayShort(added, true)}` : 'sans relevé sur l’une des périodes comparées'})`);
  return `hors ${andList([...new Set(items)])}`;
}

// ------------------------------------------------------------------ estimate from the meter
export interface OfflineEstimate {
  /** room -> day -> kWh estimated (only the offline days with a meter reading). */
  days: Map<string, Map<string, number>>;
  /** Usual « autres usages » per day: a + b × degree days, fitted on the days all rooms read. */
  baseline: { a: number; b: number; days: number } | null;
}

const REF_DAYS = 365;
const MIN_REF_DAYS = 30;

/**
 * #346: the share of the rooms offline, day by day, from the meter: Linky − every room still
 * measured − the usual other usages (fitted on the year before the first run, on the days all
 * rooms read, against the degree days when the weather is known). Split between the rooms
 * offline the same day by their consumption over that reference year. Never negative; nothing
 * without Linky or with less than a month of reference.
 */
export function estimateOffline(records: DayRecord[], runs: OfflineRun[], linky: Map<string, number>, weather: Weather | null): OfflineEstimate {
  const out: OfflineEstimate = { days: new Map(), baseline: null };
  runs = runs.filter((r) => !r.stopped && !r.cut); // a stove, or a circuit off (#1054), uses next to no electricity: nothing to estimate
  if (!runs.length || !linky.size) return out;
  const measured = new Map<string, number>();
  for (const r of records) measured.set(r.day, (measured.get(r.day) ?? 0) + r.kwh);
  const offDays = new Map<string, string[]>(); // day -> rooms offline
  for (const run of runs) for (let d = run.from; d <= run.to; d = addDays(d, 1)) (offDays.get(d) ?? offDays.set(d, []).get(d)!).push(run.room);
  const start = runs.reduce((a, r) => (r.from < a ? r.from : a), runs[0].from);
  const refFrom = addDays(start, -REF_DAYS);
  const deg = (d: string) => {
    const w = weather?.get(d);
    return w ? dju(w) : null;
  };
  const points: [number, number][] = [];
  let sum = 0;
  for (const [d, l] of linky) {
    if (d < refFrom || d >= start || offDays.has(d) || !measured.has(d)) continue;
    const x = weather ? deg(d) : 0;
    if (x === null) continue;
    points.push([x, l - measured.get(d)!]);
    sum += l - measured.get(d)!;
  }
  if (points.length < MIN_REF_DAYS) return out;
  const fit = weather ? linearFit(points) : null;
  out.baseline = fit ? { a: fit.intercept, b: fit.slope, days: points.length } : { a: sum / points.length, b: 0, days: points.length };
  // weights: each room's consumption over the reference year
  const weight = new Map<string, number>();
  for (const r of records) if (r.day >= refFrom && r.day < start) weight.set(r.room, (weight.get(r.room) ?? 0) + r.kwh);
  for (const [d, rooms] of offDays) {
    const l = linky.get(d);
    if (l === undefined || !measured.has(d)) continue; // a day lost for every room is not this room's
    const x = weather ? deg(d) : 0;
    if (x === null) continue;
    const gap = Math.max(0, l - (measured.get(d) ?? 0) - (out.baseline.a + out.baseline.b * x));
    const w = rooms.map((r) => weight.get(r) ?? 0);
    const tw = w.reduce((a, b) => a + b, 0);
    rooms.forEach((room, i) => {
      const share = tw > 0 ? w[i] / tw : 1 / rooms.length;
      (out.days.get(room) ?? out.days.set(room, new Map()).get(room)!).set(d, gap * share);
    });
  }
  return out;
}

/** kWh estimated for a room over [from, to] (null when nothing is estimated there). */
export function estimatedIn(est: OfflineEstimate, room: string, from: string, to: string): number | null {
  const days = est.days.get(room);
  if (!days) return null;
  let s = 0;
  let n = 0;
  for (const [d, v] of days) if (d >= from && d <= to) (s += v), n++;
  return n ? s : null;
}

/** The estimate with display ids (household view: summed per group). */
export function displayEstimate(est: OfflineEstimate, roomMap?: Map<string, string>): OfflineEstimate {
  if (!roomMap?.size) return est;
  const days = new Map<string, Map<string, number>>();
  for (const [room, m] of est.days) {
    const id = roomMap.get(room) ?? room;
    const into = days.get(id) ?? days.set(id, new Map()).get(id)!;
    for (const [d, v] of m) into.set(d, (into.get(d) ?? 0) + v);
  }
  return { days, baseline: est.baseline };
}
