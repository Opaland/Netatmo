// #1054 (first slice of #349): the electrical panel as entered in ⚙ Mon logement: boards, rows (one
// residual-current device each), breakers. It says which rooms are cut on purpose, at the breaker: a
// room without readings whose heating circuits are all noted off is « coupée au tableau », not
// « hors ligne » (same rule in collector/panel.py, held by __fixtures__/panel-cut.json). Pure, no
// DOM; never trusted (read back from a note or from the encrypted meta).
import { cleanName } from './floorplan';
import { ROOM_ID } from './room-id';

export const USES = {
  radiateur: 'Radiateur',
  'seche-serviettes': 'Sèche-serviettes',
  'chauffe-eau': 'Chauffe-eau',
  cuisson: 'Cuisson',
  electromenager: 'Électroménager',
  prises: 'Prises',
  eclairage: 'Éclairage',
  recharge: 'Recharge de voiture',
  clim: 'Climatisation',
  reserve: 'Réserve',
  autre: 'Autre',
};
export type Use = keyof typeof USES;
/** Types of the residual-current device of a row; '' : none, or not known. */
export const RCD_TYPES = ['AC', 'A'] as const;
/** Ratings offered, in amperes; 0: not said. */
export const RATINGS = [2, 6, 10, 16, 20, 25, 32, 40];
export const MAX_BOARDS = 3;
export const MAX_ROWS = 6;
/** In the whole panel: the largest one must fit in a repository secret (panel.test.ts). */
export const MAX_BREAKERS = 96;

export interface Breaker {
  label: string;
  amps: number;
  use: Use;
  /** Id of an Intuis room, or ''. */
  room: string;
  /** Usually switched off. */
  off: boolean;
  /** #1190: its name before it was renamed on this device: how another tab still knows it. Never sent (panelJson). */
  was?: string;
}
export interface Row {
  rcd: (typeof RCD_TYPES)[number] | '';
  breakers: Breaker[];
}
export interface Board {
  name: string;
  rows: Row[];
}
export interface Panel {
  boards: Board[];
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const items = (o: Record<string, unknown>, k: string, max: number): unknown[] => (Object.hasOwn(o, k) && Array.isArray(o[k]) ? (o[k] as unknown[]).slice(0, max) : []);

export function parsePanel(v: unknown): Panel | null {
  const root = obj(v);
  if (!root) return null;
  let left = MAX_BREAKERS;
  const boards: Board[] = [];
  for (const b of items(root, 'boards', MAX_BOARDS * 2)) {
    const bo = obj(b);
    if (!bo || boards.length >= MAX_BOARDS) continue;
    const rows: Row[] = [];
    for (const r of items(bo, 'rows', MAX_ROWS * 2)) {
      const ro = obj(r);
      if (!ro || rows.length >= MAX_ROWS) continue;
      const breakers: Breaker[] = [];
      for (const c of items(ro, 'breakers', MAX_BREAKERS * 2)) {
        const x = obj(c);
        if (!x || left <= 0) continue;
        left--;
        const label = cleanName(x.label);
        const was = cleanName(x.was);
        breakers.push({
          label,
          amps: RATINGS.includes(x.amps as number) ? (x.amps as number) : 0,
          use: typeof x.use === 'string' && Object.hasOwn(USES, x.use) ? (x.use as Use) : 'autre',
          room: typeof x.room === 'string' && ROOM_ID.test(x.room) ? x.room : '',
          off: x.off === true,
          ...(was && was !== label ? { was } : {}),
        });
      }
      rows.push({ rcd: RCD_TYPES.find((t) => t === ro.rcd) ?? '', breakers });
    }
    boards.push({ name: cleanName(bo.name), rows });
  }
  return boards.length ? { boards } : null;
}

/** The canonical text of a panel (fields in a fixed order): what is sealed, and how two compare. */
export const panelJson = (p: Panel): string => JSON.stringify(parsePanel(p) ?? { boards: [] }, (k, v: unknown) => (k === 'was' ? undefined : v));

/** #1190: name a breaker, keeping the first name it had: another tab may be changing it under that one. */
export function rename(c: Breaker, label: string) {
  const first = c.was ?? c.label;
  c.label = label;
  if (first && first !== label) c.was = first;
  else delete c.was;
}

export const breakersOf = (p: Panel | null): Breaker[] => p?.boards.flatMap((b) => b.rows.flatMap((r) => r.breakers)) ?? [];

/**
 * The rooms cut at the panel: at least one circuit supplies the room (a radiator circuit for a
 * heated room, the water heater's for the water heater) and every one of them is noted off.
 */
export function cutRooms(p: Panel | null, rooms: { id: string; category: string }[]): Set<string> {
  const all = breakersOf(p);
  const supply: Record<string, Use> = { heating: 'radiateur', water_heater: 'chauffe-eau' };
  return new Set(
    rooms
      .filter((r) => {
        const mine = all.filter((c) => c.room === r.id && Object.hasOwn(supply, r.category) && c.use === supply[r.category]);
        return mine.length > 0 && mine.every((c) => c.off);
      })
      .map((r) => r.id),
  );
}
