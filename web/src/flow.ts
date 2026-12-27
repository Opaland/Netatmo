// #807 « Où va l'électricité »: the meter on the left, one row per destination on the right (rooms
// heated, hot water, appliances, standby, what no device measures), joined by ribbons whose
// thickness is their share. Pure, no DOM, tested. No new sum (AGENTS.md § 5): the kWh are those of
// `breakdown` (« Autres usages en détail »), the heating of the rooms is only named room by room.
import type { Breakdown, Part } from './breakdown';

export type FlowKind = 'heating' | 'water' | 'appliance' | 'standby' | 'other';

export interface Flow {
  key: string;
  name: string;
  kind: FlowKind;
  kwh: number;
  /** Share of the meter, 0-100 (of the sum of the sources when they exceed the meter). */
  pct: number;
  /** Several destinations in one row (« 3 autres pièces »). */
  merged?: number;
  part?: Part;
}

export interface FlowChart {
  total: number;
  flows: Flow[];
  /** kWh the sources count beyond the meter (0 when consistent). */
  over: number;
}

/** Rows kept by name in a group; beyond, the smallest ones share a row (a screen of phone holds about ten). */
export const MAX_ROOMS = 6;
export const MAX_APPLIANCES = 4;

type Draft = Omit<Flow, 'pct'>;

function capped(all: Draft[], max: number, rest: (n: number) => string, key: string): Draft[] {
  const sorted = all.filter((f) => f.kwh > 0).sort((a, b) => b.kwh - a.kwh || a.name.localeCompare(b.name, 'fr'));
  if (sorted.length <= max) return sorted;
  const small = sorted.slice(max - 1);
  return [...sorted.slice(0, max - 1), { key, name: rest(small.length), kind: small[0].kind, kwh: small.reduce((s, f) => s + f.kwh, 0), merged: small.length }];
}

/** `rooms`: the heating of each room on the days of `b`; what they do not carry is « Pièces retirées ». */
export function flowChart(b: Breakdown, rooms: { id: string; name: string; kwh: number }[]): FlowChart {
  const heated: Draft[] = rooms.map((r) => ({ key: r.id, name: r.name, kind: 'heating', kwh: r.kwh }));
  const gone = b.heating - rooms.reduce((s, r) => s + r.kwh, 0);
  if (gone > 0.05) heated.push({ key: 'gone', name: 'Pièces retirées', kind: 'heating', kwh: gone });
  const parts = (kind: Part['kind'][]) => b.parts.filter((p) => kind.includes(p.kind));
  const drafts: Draft[] = [
    ...capped(heated, MAX_ROOMS, (n) => `${n} autres pièces`, 'rooms'),
    { key: 'water', name: 'Eau chaude', kind: 'water', kwh: b.water },
    ...capped(
      parts(['plug', 'declared']).map((p, i) => ({ key: `part-${i}`, name: p.name, kind: 'appliance', kwh: p.kwh, part: p })),
      MAX_APPLIANCES,
      (n) => `${n} autres appareils`,
      'appliances',
    ),
    ...parts(['talon']).map((p): Draft => ({ key: 'standby', name: p.name, kind: 'standby', kwh: p.kwh, part: p })),
    ...parts(['unexplained']).map((p): Draft => ({ key: 'other', name: p.name, kind: 'other', kwh: p.kwh, part: p })),
  ];
  const kept = drafts.filter((f) => f.kwh > 0);
  const sum = kept.reduce((s, f) => s + f.kwh, 0);
  const base = Math.max(b.linky, sum);
  return { total: b.linky, over: Math.max(0, sum - b.linky), flows: kept.map((f) => ({ ...f, pct: base > 0 ? (f.kwh / base) * 100 : 0 })) };
}

/** Height of a row in the drawing; the rows of the list share the height equally. */
export const ROW = 100;
const FILL = 0.76; // the largest ribbon, in a row
const HAIR = 1.5; // a ribbon too thin to be seen keeps a hairline

/**
 * The ribbons, in a drawing 100 wide and ROW high per row: each leaves the bar of the meter at its
 * place in the stack and ends in the middle of its row, with the same thickness all along.
 */
export function ribbons(flows: Pick<Flow, 'pct'>[]): { bar: { y: number; h: number }; paths: string[] } {
  if (!flows.length) return { bar: { y: 0, h: 0 }, paths: [] };
  const height = flows.length * ROW;
  const sum = flows.reduce((s, f) => s + f.pct, 0);
  const scale = Math.min((ROW * FILL) / Math.max(...flows.map((f) => f.pct)), height / sum);
  const h = sum * scale;
  const n = (v: number) => String(Math.round(v * 100) / 100);
  let y = (height - h) / 2;
  const bar = { y, h };
  const paths = flows.map((f, i) => {
    const t = f.pct * scale;
    const draw = Math.max(t, HAIR);
    const from = y + (t - draw) / 2;
    const to = i * ROW + (ROW - draw) / 2;
    y += t;
    return `M0 ${n(from)}C50 ${n(from)} 50 ${n(to)} 100 ${n(to)}V${n(to + draw)}C50 ${n(to + draw)} 50 ${n(from + draw)} 0 ${n(from + draw)}Z`;
  });
  return { bar, paths };
}
