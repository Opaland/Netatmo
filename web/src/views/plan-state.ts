// #202: the plan of the house as the app applies it: this device's draft (sealed with the data key,
// local-store.ts) while it is not saved for the household, else the household's plan (repository
// secret FLOOR_PLAN_JSON, sealed in the browser, copied into the encrypted meta by the nightly
// collection). The same two layers as the stove's wood (wood-state.ts); one reader, parsePlan.
import { ds, noteReplaced, onDatasetLoaded, rawDataset, rerender } from '../app';
import type { Dataset } from '../data';
import { type FloorPlan, emptyPlan, parsePlan, planJson, takenIds } from '../floorplan';
import { loadNote, noteKept, settledNote, updateNote } from '../local-store';
import { merge } from '../merge';

export const PLAN_SECRET = 'FLOOR_PLAN_JSON';
const NOTE = 'plan-draft';
let draft: FloorPlan | null = null;
let loadedFor: Dataset | null = null;
/** The last change of this tab: an earlier one that ends its writing does not undo it. */
let last = 0;
/** What was shown before changes that did not fit (`planFull`): they stay on the screen, and go with the next one. */
let unfit: FloorPlan | null = null;
/** Notes read again: a change still being sealed was drawn without it. */
let reads = 0;
onDatasetLoaded(() => {
  if (unfit && ds && ds === loadedFor && !noteReplaced(NOTE)) return void again(unfit); // the notes read again (another tab): what is not kept is only here
  draft = null;
  unfit = null;
  loadedFor = null;
  reads++;
});

/** The household's plan (FLOOR_PLAN_JSON → meta.floor_plan); null: none recorded. */
export const sharedPlan = (): FloorPlan | null => parsePlan(((rawDataset() ?? ds)?.meta as { floor_plan?: unknown } | undefined)?.floor_plan);

const validDraft = (v: unknown): FloorPlan | null => (v === null ? null : parsePlan(v));
const canonical = (p: FloorPlan): FloorPlan => parsePlan(JSON.parse(planJson(p))) ?? emptyPlan();

const count = (p: FloorPlan) => p.levels.reduce((n, l) => n + l.rooms.length + l.devices.length, 0);

/** This device's draft (null: none); read once per dataset, the page redrawn if there is one. */
export function planDraft(): FloorPlan | null {
  const d = ds;
  if (d && loadedFor !== d) {
    loadedFor = d;
    void loadNote<FloorPlan | null>(NOTE, d.source, d.key, validDraft, null).then((v) => {
      if (v && ds === d && !draft) {
        draft = v;
        rerender();
      }
    });
  }
  return draft;
}

/**
 * Keep the plan as changed here from the one shown (or drop this device's version, null). #1190: the change is
 * put into what the device holds now, another tab may have drawn since. `kept` false: it could not be saved
 * (it lasts until locking); `renamed`: the items added here whose id the other tab had just taken.
 */
export async function setPlanDraft(p: FloorPlan | null): Promise<{ kept: boolean; renamed: Map<string, string> }> {
  const d = ds!;
  const shared = sharedPlan();
  const own = (v: FloorPlan) => (shared && planJson(v) === planJson(shared) ? null : canonical(v));
  const seen = unfit ?? canonical(currentPlan() ?? emptyPlan());
  const typed = p && canonical(p);
  const mine = ++last;
  const before = reads;
  let renamed = new Map<string, string>();
  let full = false;
  draft = typed && own(typed);
  const { value, kept } = await updateNote<FloorPlan | null>(
    NOTE,
    d.source,
    d.key,
    validDraft,
    null,
    (stored) => {
      full = false;
      if (!typed) return null;
      let next: FloorPlan;
      ({ next, renamed, full } = joined(seen, typed, stored));
      return full ? stored : own(next);
    },
    (v) => v === null,
  );
  if (ds === d && mine === last) {
    unfit = full ? seen : null;
    draft = full ? typed && own(typed) : value;
    if (before !== reads) rerender();
  }
  return { kept, renamed };
}
/** `typed`, changed from `seen`, put into what the device holds; `full`: over the bounds of a level. */
function joined(seen: FloorPlan, typed: FloorPlan, stored: FloorPlan | null) {
  const now = canonical(stored ?? sharedPlan() ?? emptyPlan());
  const renamed = takenIds(seen, typed, now);
  const free = <T extends { id: string }>(x: T): T => ({ ...x, id: renamed.get(x.id) ?? x.id });
  const next = merge(seen, { levels: typed.levels.map((l) => ({ ...l, rooms: l.rooms.map(free), devices: l.devices.map(free) })) }, now);
  return { next, renamed, full: count(next) > count(canonical(next)) };
}
/** The other tab may have made room: the changes that did not fit are tried again; still over, nothing is written. */
async function again(seen: FloorPlan) {
  const d = ds!;
  const typed = canonical(currentPlan() ?? emptyPlan());
  const mine = last;
  const now = await loadNote<FloorPlan | null>(NOTE, d.source, d.key, validDraft, null);
  if (ds !== d || mine !== last || !unfit || joined(seen, typed, now).full) return;
  await setPlanDraft(typed);
  if (ds === d) rerender();
}
/** #1190: with what another tab added, the last changes go over the bounds of a level: shown, not kept. */
export const planFull = () => unfit !== null;
export const planPersisted = () => noteKept(NOTE, ds!.source);

/** #1190: the plan to save for the household: as the device holds it, with what another tab is writing. */
export async function planToSend(): Promise<FloorPlan> {
  const d = ds!;
  const shared = sharedPlan();
  return (await settledNote<FloorPlan | null>(NOTE, d.source, d.key, validDraft, null)) ?? shared ?? emptyPlan();
}

/** What the app shows: this device's draft, else the household's plan; null: no plan at all. */
export const currentPlan = (): FloorPlan | null => planDraft() ?? sharedPlan();
