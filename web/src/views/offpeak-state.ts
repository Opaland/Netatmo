// #428: the off-peak hours as the app applies them (rules in offpeak.ts): read in the half hours
// of the radiators, else typed in ⚙ Mon contrat (a note encrypted with the data key on this
// device, local-store.ts), else 22 h → 6 h stated as an assumption. #441: dated, read over the
// year of the solar simulator and a margin, one period per placement found.
import { addDays } from '../aggregate';
import { datasetDoc, ds, noteReplaced, onDatasetLoaded, onDatasetOpened, onLock } from '../app';
import { type Dataset, loadRoom30 } from '../data';
import { loadNote, settledNote, updateNote } from '../local-store';
import { merge } from '../merge';
import { type HcPeriod, MAX_RANGES, type OffPeak, type TypedRange, parseHcRanges, periodsFromR30, resolveOffPeak } from '../offpeak';
import type { Room30 } from '../room30';

/** #441: days of half hours read: the 365 of the solar simulator, and a margin before them. */
const DAYS = 400;
const NOTE = 'offpeak-ranges';

function lastDay30(r30: Room30): string | null {
  let last: string | null = null;
  for (const days of r30.values()) for (const d of days.keys()) if (!last || d > last) last = d;
  return last;
}

const readDoc = datasetDoc(async (d): Promise<HcPeriod[] | null> => {
  const last = d.meta.last_day;
  if (!last || !(d.meta.room30_years ?? []).length) return null;
  const r30 = await loadRoom30(d, addDays(last, -DAYS));
  const to = lastDay30(r30);
  return to ? periodsFromR30(r30, addDays(to, -(DAYS - 1)), to) : null;
});
const typedDoc = datasetDoc((d) => loadNote(NOTE, d.source, d.key, parseHcRanges, [] as TypedRange[]));

/**
 * The off-peak hours to apply, or null while the half hours or the note are loading (`then` is
 * called once they are). Half hours that cannot be loaded (offline) fall back to what is typed.
 */
export function offPeakNow(then?: () => void): OffPeak | null {
  const d = ds;
  if (!d) return null;
  const cb = then ? () => then() : undefined;
  const read = readDoc.get(d, cb);
  const typed = typedDoc.get(d, cb);
  if (readDoc.status(d) === 'loading' || typedDoc.status(d) === 'loading') return null;
  return resolveOffPeak(read ?? null, typed ?? []);
}

/**
 * The ranges typed on this device, each « à compter du » a day or not (empty: none, or not read
 * yet: `then` is called once they are).
 */
export function typedRanges(then?: () => void): TypedRange[] {
  return typedDoc.get(ds, then ? () => then() : undefined) ?? [];
}

/** #797: the typed ranges once read, for a view that loads its own half hours (the schedules). */
export async function typedRangesOf(d: Dataset): Promise<TypedRange[]> {
  return loadNote(NOTE, d.source, d.key, parseHcRanges, [] as TypedRange[]);
}

/** #1190: the ranges to send: as the device holds them, with what another tab is writing. */
export async function rangesToSend(d: Dataset): Promise<TypedRange[]> {
  const now = await settledNote(NOTE, d.source, d.key, parseHcRanges, [] as TypedRange[]);
  if (!now.length) typedDoc.reset(); // emptied in another tab: the card is drawn without them
  return now;
}

/** #1190: the form as typed when it was refused (one range wrong, or too many): shown again until it is saved,
 * whatever page is seen meanwhile. `shown`: the ranges it was drawn from; `why`: what to say. */
export interface RefusedForm {
  rows: Record<'from' | 'to' | 'since' | 'season', string>[];
  shown: TypedRange[];
  why: string;
}
let refused: RefusedForm | null = null;
export const refusedForm = () => refused;
export const keepRefused = (f: RefusedForm | null) => void (refused = f);
onDatasetOpened(() => (refused = null));
onLock(() => (refused = null));
onDatasetLoaded(() => {
  if (noteReplaced(NOTE)) refused = null; // a file taken back here: its ranges are shown
});

/**
 * Keep the ranges as typed over those the form showed (empty: forget them); false when they could not be kept
 * encrypted (until locking). #1190: a range another tab kept meanwhile stays, once; « full »: with it there are
 * more than MAX_RANGES, nothing is changed.
 */
export async function setTypedRanges(ranges: TypedRange[], shown: TypedRange[]): Promise<boolean | 'full'> {
  const d = ds!;
  const clean = parseHcRanges(ranges);
  let full = false;
  const change = (now: TypedRange[]) => {
    const all = new Set(merge(shown, clean, now).map((r) => JSON.stringify(r)));
    full = all.size > MAX_RANGES;
    return full ? now : parseHcRanges([...all].map((r) => JSON.parse(r)));
  };
  const { kept } = await updateNote(NOTE, d.source, d.key, parseHcRanges, [] as TypedRange[], change, (l) => !l.length);
  typedDoc.reset();
  return full ? 'full' : kept;
}
