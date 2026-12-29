// #1195: a month « moins que d'habitude » spent in colder rooms is not good news alone: one neutral
// sentence under the verdict (Accueil and vue Proche), on the threshold and the sources of Air et confort.
import { ds, state } from '../app';
import { coldMore, isUnheated } from '../comfort';
import { collectedDay } from '../cold';
import { fmt1, plural } from '../glossary';
import { routeKey } from '../router';
import { esc } from '../ui';
import { leftName, stoppedShown } from './offline-rooms';
import { heatedRooms, measured, stationKey } from './room-temps';
import type { Scope } from './verdict-scope';

/** Hourly readings of a day under which it is not whole. */
const WHOLE_DAY = 20;

export interface ColderRoom {
  id: string;
  name: string;
  now: number;
  before: number;
  unit: 'h' | 'day';
}

/** The days whose mean covers a few hours only (#1157), whatever the sensor. */
function partialDays(): Set<string> {
  const day = collectedDay(ds!.meta);
  return new Set([...Object.values(ds!.meta.partial_means ?? {}).flat(), ...(day ? [day] : [])]);
}

/**
 * The room that was clearly colder over [from, to] than a year earlier, the most so. A room switched
 * off on purpose, or left out of the verdict (`sc`), explains nothing of it. Hours when the station
 * counted them on enough days (at 19 °C only), and their answer stands; else days with a mean under
 * the threshold.
 */
export function colderRoom(sc: Pick<Scope, 'v' | 'left' | 'unmeasured' | 'records'>, from: string, to: string): ColderRoom | null {
  if (sc.v?.level !== 'low') return null;
  const thr = state.comfortThreshold;
  const stopped = stoppedShown();
  const left = new Set([...sc.left, ...sc.unmeasured.names].map(leftName));
  // the rooms the verdict counts the heating of (a selection, « Eau chaude » alone)
  const counts = new Set(sc.records.filter((r) => r.cat === 'heating' && r.day >= from && r.day <= to).map((r) => r.room));
  const partial = partialDays();
  let best: (ColderRoom & { more: number }) | null = null;
  for (const { id, name } of heatedRooms()) {
    if (!counts.has(id) || stopped.has(id) || left.has(name) || isUnheated(name)) continue;
    const counted = thr === 19 ? ds!.station?.hours?.[stationKey(id) ?? ''] : undefined;
    const hours = new Map(Object.entries(counted ?? {}).flatMap(([d, v]): [string, number][] => (v.cold !== undefined && v.n >= WHOLE_DAY ? [[d, v.cold]] : [])));
    const days = new Map([...measured(id).days].flatMap(([d, t]): [string, number][] => (typeof t === 'number' && !partial.has(d) ? [[d, t < thr ? 1 : 0]] : [])));
    const h = coldMore(hours, from, to, 24);
    const c = h ?? coldMore(days, from, to, 1);
    if (!c?.more) continue;
    const more = (c.now - c.before) * (h ? 1 : 24);
    if (!best || more > best.more) best = { id, name, now: c.now, before: c.before, unit: h ? 'h' : 'day', more };
  }
  return best;
}

/** « Plus froid : Salon, 96 h sous 19 °C (12 h l’an dernier). » (#311: short, the screen holds in three), or ''. */
export function colderSentence(sc: Scope, from: string, to: string, plain = false): string {
  const c = colderRoom(sc, from, to);
  if (!c) return '';
  const said = (n: number) => (c.unit === 'day' ? plural(n, 'jour') : plain ? plural(n, 'heure') : `${n}\u00a0h`);
  const room = `<a class="link" href="#${routeKey({ page: 'piece', room: c.id })}">${esc(c.name)}</a>`;
  const thr = esc(`${fmt1(state.comfortThreshold).replace(/,0$/, '')}\u00a0°C`);
  // S-7.13: 15 words at most in the vue Proche
  return plain
    ? `Plus froid que l'an dernier : ${room}, ${said(c.now)} sous ${thr}, contre ${c.before}.`
    : `Plus froid : ${room}, ${said(c.now)} sous ${thr} (${c.before}${c.unit === 'h' ? '\u00a0h' : ''} l’an dernier).`;
}
