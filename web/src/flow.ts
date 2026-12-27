// #807 « Où va l'électricité »: the meter on the left, one row per destination on the right (rooms
// heated, hot water, appliances, standby, what no device measures), joined by ribbons whose
// thickness is their share. Pure, no DOM, tested. No new sum (AGENTS.md § 5): the kWh are those of
// `breakdown` (« Autres usages en détail »), the heating of the rooms is only named room by room.
import type { Breakdown, Part } from './breakdown';
import { andList } from './glossary';
import { roundShares } from './meter';

export type FlowKind = 'heating' | 'water' | 'appliance' | 'standby' | 'other';

export interface Flow {
  key: string;
  name: string;
  kind: FlowKind;
  kwh: number;
  /** Share of the meter, 0-100 (of the sum of the sources when they exceed the meter): the ribbon. */
  pct: number;
  /** The same as written: whole, and the figure of the sentence for a row alone in its kind. */
  share: number;
  /** Several destinations in one row (« 3 autres pièces »). */
  merged?: number;
  /** The parts of the breakdown behind the row (appliances, standby, what is left). */
  parts?: Part[];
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

type Draft = Omit<Flow, 'pct' | 'share'>;

function capped(all: Draft[], max: number, rest: (n: number) => string, key: string): Draft[] {
  const sorted = all.filter((f) => f.kwh > 0).sort((a, b) => b.kwh - a.kwh || a.name.localeCompare(b.name, 'fr'));
  if (sorted.length <= max) return sorted;
  const small = sorted.slice(max - 1);
  return [...sorted.slice(0, max - 1), { key, name: rest(small.length), kind: small[0].kind, kwh: small.reduce((s, f) => s + f.kwh, 0), merged: small.length, parts: small.flatMap((f) => f.parts ?? []) }];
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
      parts(['plug', 'declared']).map((p, i) => ({ key: `part-${i}`, name: p.name, kind: 'appliance', kwh: p.kwh, parts: [p] })),
      MAX_APPLIANCES,
      (n) => `${n} autres appareils`,
      'appliances',
    ),
    ...parts(['talon']).map((p): Draft => ({ key: 'standby', name: p.name, kind: 'standby', kwh: p.kwh, parts: [p] })),
    ...parts(['unexplained']).map((p): Draft => ({ key: 'other', name: p.name, kind: 'other', kwh: p.kwh, parts: [p] })),
  ];
  const kept = drafts.filter((f) => f.kwh > 0);
  const sum = kept.reduce((s, f) => s + f.kwh, 0);
  const base = Math.max(b.linky, sum);
  const whole = groupShares(kept);
  // a row alone in its kind says the figure of the sentence; the others are rounded each for itself,
  // so that two equal rooms never read 8 % and 7 %
  const alone = (f: Draft) => kept.filter((x) => x.kind === f.kind).length === 1;
  return { total: b.linky, over: Math.max(0, sum - b.linky), flows: kept.map((f) => ({ ...f, pct: base > 0 ? (f.kwh / base) * 100 : 0, share: alone(f) ? whole[f.kind] : Math.round((f.kwh / base) * 100) })) };
}

/**
 * The whole shares of the kinds: the three groups of « Part des usages » rounded first, then the
 * third one shared between appliances, standby and what is left. One rounding for the sentence and
 * for a row alone in its kind.
 */
function groupShares(flows: Pick<Flow, 'kind' | 'kwh'>[]): Record<FlowKind, number> {
  const of = (k: FlowKind) => flows.filter((f) => f.kind === k).reduce((s, f) => s + f.kwh, 0);
  const rest = [of('appliance'), of('standby'), of('other')];
  const [heating, water, others] = roundShares([of('heating'), of('water'), rest[0] + rest[1] + rest[2]]);
  const [appliance, standby, other] = roundShares(rest, others);
  return { heating, water, appliance, standby, other };
}

/** « 12 % »; a share that rounds to nothing is not 0. */
export const pct = (share: number) => (share > 0 ? `${share}\u00a0%` : 'moins de 1\u00a0%');

/**
 * What the sources count beyond the meter, by the names of those that are there, and where to look.
 * Heating and hot water over the meter by themselves: no plug is to blame.
 */
export function overText(flows: Pick<Flow, 'kind' | 'kwh'>[], total: number, over: string): { text: string; check: boolean } {
  const of = (k: FlowKind) => flows.filter((f) => f.kind === k).reduce((s, f) => s + f.kwh, 0);
  const names = ([['heating', 'chauffage'], ['water', 'eau chaude'], ['appliance', 'appareils'], ['standby', 'veille']] as const).filter(([k]) => of(k) > 0).map(([, n]) => n);
  const text = `${andList([...names])} font ${over} de plus que le compteur, et les parts sont calculées sur leur somme.`;
  if (of('heating') + of('water') > total) return { text: `${text} Le chauffage et l’eau chaude le dépassent à eux seuls : leurs relevés et ceux du compteur ne concordent pas.`, check: false };
  return { text: `${text}${of('standby') > 0 ? ' La veille est une estimation, d’après le niveau bas des nuits.' : ''}`, check: of('appliance') > 0 };
}

/**
 * What a row owes to an estimate, or misses, from the days its plugs measured: a Shelly plug counts
 * its mean on the other days, a Meross one its measured days only (breakdown.ts). Null: measured all along.
 */
export function measuredNote(f: Pick<Flow, 'parts' | 'merged'>, days: number): string | null {
  const short = (f.parts ?? []).filter((p) => p.kind === 'plug' && p.measuredDays! < days);
  const meross = short.filter((p) => p.brand === 'meross').length;
  if (!short.length) return null;
  if (f.merged) return short.length > meross ? 'en partie estimé' : 'incomplet';
  return meross ? 'incomplet' : 'estimé';
}

/** The days measured behind those words, under the drawing: « 30 à 90 jours mesurés sur 365 » (each plug in « Autres usages en détail »). */
export function measuredDetail(flows: Pick<Flow, 'parts'>[], days: number): string {
  const n = flows.flatMap((f) => f.parts ?? []).filter((p) => p.kind === 'plug' && p.measuredDays! < days).map((p) => p.measuredDays!);
  if (!n.length) return '';
  const [lo, hi] = [Math.min(...n), Math.max(...n)];
  return `${lo === hi ? '' : `${lo} à `}${hi} jour${hi > 1 ? 's' : ''} mesuré${hi > 1 ? 's' : ''} sur ${days}`;
}

/**
 * The answer in words. The shares add up to 100 and agree with « Part des usages » (groupShares).
 */
export function flowSentence(flows: Pick<Flow, 'kind' | 'kwh'>[], standbyKnown: boolean): string {
  const of = (k: FlowKind) => flows.filter((f) => f.kind === k).reduce((s, f) => s + f.kwh, 0);
  const s = groupShares(flows);
  const said = (
    [
      ['au chauffage', s.heating, of('heating')],
      ['à l’eau chaude', s.water, of('water')],
      ['aux appareils suivis', s.appliance, of('appliance')],
      ['à la veille', s.standby, of('standby')],
    ] as const
  )
    .filter(([, , kwh]) => kwh > 0)
    .map(([to, p]) => `${pct(p)} ${to}`);
  const known = said.length ? `${said.join(', ')}.` : '';
  if (of('other') <= 0) return known;
  const what = standbyKnown ? 'par exemple la cuisson, l’éclairage ou un appareil non suivi' : 'la veille, que seule la courbe de charge permet d’estimer, la cuisson, l’éclairage ou un appareil non suivi';
  return `${known} Le reste, ${pct(s.other)}, n’est attribué à aucun appareil : ${what}.`.trim();
}

/** Height of a row in the drawing; the rows of the list share the height equally. */
export const ROW = 100;
const FILL = 0.76; // the largest ribbon, in a row
const HAIR = 3; // about 2 px: a ribbon too thin to be seen keeps a hairline

/**
 * The ribbons, in a drawing 100 wide and ROW high per row: each leaves the bar of the meter at its
 * place in the stack and ends in the middle of its row, with the same thickness all along.
 */
export function ribbons(flows: Pick<Flow, 'pct'>[]): { bar: { y: number; h: number }; paths: string[] } {
  if (!flows.length) return { bar: { y: 0, h: 0 }, paths: [] };
  const sum = flows.reduce((s, f) => s + f.pct, 0);
  const scale = (ROW * FILL) / Math.max(...flows.map((f) => f.pct));
  const h = sum * scale;
  const n = (v: number) => String(Math.round(v * 100) / 100);
  // at the top, level with the first row: on a phone the source is seen before the first scroll
  let y = (ROW * (1 - FILL)) / 2;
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
