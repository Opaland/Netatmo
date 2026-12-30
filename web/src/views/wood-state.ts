// #366: the wood of the stove, as the app applies it: this device's draft (encrypted with the data
// key, local-store.ts) while it is not saved for the household, else the household's settings
// (repository secret WOOD_JSON, #459, copied into the encrypted meta by the nightly collection).
// The heat and cost per day are computed once per dataset and settings (wood.ts).
import { ds, onDatasetLoaded, rawDataset, rerender } from '../app';
import type { Dataset } from '../data';
import { loadNote, noteKept, settledNote, updateNote } from '../local-store';
import { type WoodSettings, parseWood, woodDaily, woodIn, woodJson } from '../wood';
import { lastDay } from '../ui';
import { type StoveFires, parseFires } from '../stove-fires';
import { stoppedRooms } from './offline-rooms';
import { stoveHeated } from '../room-offline';

const NOTE = 'wood-draft';
let draft: WoodSettings | null = null;
let loadedFor: Dataset | null = null;
onDatasetLoaded(() => {
  draft = null;
  loadedFor = null;
});

/** The settings recorded by the collection (WOOD_JSON → meta.wood). */
export const sharedWood = (): WoodSettings => parseWood(((rawDataset() ?? ds)?.meta as { wood?: unknown } | undefined)?.wood);

const validDraft = (v: unknown): WoodSettings | null => (v === null ? null : parseWood(v));

/** This device's draft (null: none); read once per dataset, the page redrawn if there is one. */
export function woodDraft(): WoodSettings | null {
  const d = ds;
  if (d && loadedFor !== d) {
    loadedFor = d;
    void loadNote<WoodSettings | null>(NOTE, d.source, d.key, validDraft, null).then((v) => {
      if (v && ds === d && !draft) {
        draft = v;
        rerender();
      }
    });
  }
  return draft;
}

/** Change this device's version (the household's when there is none; the same as the household's: dropped).
 * `change` gets what the device holds now: another tab may have noted a purchase since the drawing. */
export async function changeWood(change: (now: WoodSettings) => WoodSettings): Promise<void> {
  const d = ds!;
  const shared = sharedWood();
  const { value } = await updateNote<WoodSettings | null>(NOTE, d.source, d.key, validDraft, null, (now) => {
    const w = parseWood(change(now ?? shared));
    return woodJson(w) === woodJson(shared) ? null : w;
  });
  if (ds === d) draft = value;
}
/** #1190: the settings to save for the household: as the device holds them, with what another tab is writing. */
export async function woodToSend(): Promise<WoodSettings> {
  const d = ds!;
  const shared = sharedWood();
  return (await settledNote<WoodSettings | null>(NOTE, d.source, d.key, validDraft, null)) ?? shared;
}
export const woodPersisted = () => noteKept(NOTE, ds!.source);

/** What the app applies: this device's draft, else the household's settings. */
export const woodSettings = (): WoodSettings => woodDraft() ?? sharedWood();

const fireMemo = new WeakMap<object, StoveFires | null>();
/** #469: the fires the collection found (meta.stove_fires), read back once per dataset; null: none. */
export function stoveFires(): StoveFires | null {
  const meta = (rawDataset() ?? ds)!.meta;
  if (!fireMemo.has(meta)) fireMemo.set(meta, parseFires((meta as { stove_fires?: unknown }).stove_fires));
  return fireMemo.get(meta)!;
}

const memo = new WeakMap<Dataset, { key: string; daily: Map<string, [number, number]>; tooFew: number[] }>();
/** Wood heat (kWh) and cost (€) per day, for the dataset shown. */
export function woodDays(): Map<string, [number, number]> {
  const d = ds!;
  const w = woodSettings();
  const key = woodJson(w);
  const hit = memo.get(d);
  if (hit?.key === key) return hit.daily;
  const tooFew: number[] = [];
  const daily = woodDaily(w, d.weather, lastDay(), stoveFires(), tooFew); // #469: on the fires found, if any
  memo.set(d, { key, daily, tooFew });
  return daily;
}

/** The seasons whose fires found are too few to hold their wood (wood.ts MAX_FIRE_KWH), by first year. */
export function seasonsOffFires(): number[] {
  woodDays();
  return memo.get(ds!)!.tooFew;
}

/** Wood heat and cost over [from, to]; null when no wood is recorded at all. */
export function woodOver(from: string, to: string, skip?: Set<string>): { kwh: number; eur: number } | null {
  if (!woodSettings().purchases.length) return null;
  const days = woodDays();
  return woodIn(skip?.size ? new Map([...days].filter(([d]) => !skip.has(d))) : days, from, to);
}

/** Raw ids of the rooms the stove heats (#346; #440: radiators taken down, with wood bought). */
export function stoveRooms(): string[] {
  const bought = woodSettings().purchases.length > 0;
  return stoppedRooms()
    .filter((s) => stoveHeated(s, bought))
    .map((s) => s.room);
}

/** « Poêle à bois (Cuisine) »: the rooms heated by the stove (stoveRooms), if any. */
export function stoveName(): string {
  const rooms = (rawDataset() ?? ds)!.meta.rooms;
  const names = stoveRooms()
    .map((id) => rooms.find((r) => r.id === id)?.name)
    .filter((n): n is string => !!n);
  return `Poêle à bois${names.length ? ` (${names.join(', ')})` : ''}`;
}

/**
 * #433: the wood the Accueil verdict counts, day by day (woodDays: the degree-day split of
 * « Hiver contre hiver » and « Expliquer un mois »), or null: no stove declared, no wood bought,
 * or a scope without the stove's heating (hot water only, rooms picked without the stove's).
 */
export function verdictWood(cat: string, rooms: string[] | null): Map<string, [number, number]> | null {
  if (cat === 'water_heater') return null;
  const map = ds!.roomMap;
  const stove = stoveRooms().map((id) => map?.get(id) ?? id);
  if (!stove.length || !woodSettings().purchases.length) return null;
  if (rooms && !stove.some((id) => rooms.includes(id))) return null;
  return woodDays();
}
