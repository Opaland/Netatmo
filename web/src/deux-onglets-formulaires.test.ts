// #1190: the forms kept whole on this device (plan, panel, off-peak hours, location) in two tabs, two copies
// of the modules over one storage: what one changed is not erased by the next change of the other.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FloorPlan, MAX_ROOMS, freeId, parsePlan } from './floorplan';
import { merge } from './merge';
import { MAX_RANGES, type TypedRange } from './offpeak';
import { type Breaker, MAX_BREAKERS, type Panel, panelJson, rename } from './panel';
import type { LocationDraft } from './solar';

const h = vi.hoisted(() => {
  (globalThis as { document?: unknown }).document = { getElementById: () => null };
  return { ds: null as unknown, loaded: [] as (() => void)[], draws: 0, replaced: '' };
});
vi.mock('./app', async (original) => ({
  ...(await original<object>()),
  get ds() {
    return h.ds;
  },
  rawDataset: () => h.ds,
  onDatasetLoaded: (fn: () => void) => void h.loaded.push(fn),
  rerender: () => void h.draws++,
  noteReplaced: (name: string) => h.replaced === name,
}));

async function tab() {
  vi.resetModules();
  return { ...(await import('./views/plan-state')), ...(await import('./views/panel-state')), ...(await import('./views/offpeak-state')), ...(await import('./views/location')), ...(await import('./views/wood-state')) };
}
/** What a tab opened now reads. */
async function later<T>(read: (t: Awaited<ReturnType<typeof tab>>) => T) {
  const t = await tab();
  read(t);
  await vi.waitFor(() => expect(read(t)).not.toBeNull());
  return read(t);
}

/** The page about to be drawn, another tab having written (app.ts dropMovedNotes). */
const readAgain = () => h.loaded.forEach((fn) => fn());

let full = false;
beforeEach(async () => {
  full = false;
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
    key: () => null,
    length: 0,
  });
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  h.ds = { source: 'data', key, meta: { rooms: [], floor_plan: PLAN, electric_panel: PANEL }, records: [] };
});
afterEach(() => vi.unstubAllGlobals());

const room = (id: string, name: string, x = 0) => ({ id, name, x, y: 0, w: 2, h: 2 });
const PLAN: FloorPlan = { levels: [{ id: 'rdc', rooms: [room('p1', 'Salon')], devices: [] }] };
const breaker = (label: string, off = false): Breaker => ({ label, amps: 16, use: 'autre', room: '', off });
const PANEL: Panel = { boards: [{ name: 'Maison', rows: [{ rcd: 'A', breakers: [breaker('Four'), breaker('Lave-linge'), breaker('Prises')] }] }] };
const breakers = (p: Panel | null) => p!.boards[0].rows[0].breakers;
const withBreakers = (list: Panel['boards'][0]['rows'][0]['breakers']): Panel => ({ boards: [{ name: 'Maison', rows: [{ rcd: 'A', breakers: list }] }] });

describe('plan du logement', () => {
  it('une pièce ajoutée dans chaque onglet, et une déplacée : tout reste, chacune avec son identifiant', async () => {
    const [a, b] = [await tab(), await tab()];
    expect([a.currentPlan(), b.currentPlan()]).toEqual([PLAN, PLAN]); // drawn in both
    await a.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Salon', 5), room('p2', 'Cuisine')] }] });
    const { kept, renamed } = await b.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Séjour'), room('p2', 'Bureau')] }] });
    const id = renamed.get('p2')!;
    expect([kept, [...renamed.keys()], id === 'p2']).toEqual([true, ['p2'], false]);
    const rooms = [room('p1', 'Séjour', 5), room('p2', 'Cuisine'), room(id, 'Bureau')];
    expect(b.currentPlan()!.levels[0].rooms).toEqual(rooms);
    expect((await later((t) => t.planDraft()))!.levels[0].rooms).toEqual(rooms);
  });

  it('la cave ajoutée des deux côtés, une pièce retirée d’un seul', async () => {
    const [a, b] = [await tab(), await tab()];
    a.currentPlan();
    b.currentPlan();
    const cellar = (id: string, name: string) => ({ id: 'cave' as const, rooms: [room(id, name)], devices: [] });
    await a.setPlanDraft({ levels: [cellar('p2', 'Cellier'), PLAN.levels[0]] });
    await b.setPlanDraft({ levels: [cellar('p2', 'Atelier'), { id: 'rdc', rooms: [], devices: [] }] });
    expect(b.currentPlan()!.levels.map((l) => [l.id, l.rooms.map((r) => r.name)])).toEqual([['cave', ['Cellier', 'Atelier']], ['rdc', []]]);
  });

  it('une pièce retirée là-bas et remplacée : la retirer ici ne retire pas la nouvelle', async () => {
    (h.ds as { meta: { floor_plan: FloorPlan } }).meta.floor_plan = { levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Salon'), room('p2', 'Cuisine')] }] };
    const [a, b] = [await tab(), await tab()];
    a.currentPlan();
    b.currentPlan();
    await a.setPlanDraft(PLAN);
    const next = parsePlan(a.currentPlan())!;
    next.levels[0].rooms.push(room(freeId(next, 'p'), 'Bureau'));
    await a.setPlanDraft(next);
    await b.setPlanDraft(PLAN); // still shows Cuisine, takes it off
    expect((await later((t) => t.planDraft()))!.levels[0].rooms.map((r) => r.name)).toEqual(['Salon', 'Bureau']);
  });

  it('trop de pièces avec celles de l’autre onglet : dit, la saisie reste, et part dès qu’il y a la place', async () => {
    const many = (n: number, p: string) => Array.from({ length: n }, (_, i) => room(`${p}${i}`, `${p}${i}`));
    const level = (rooms: ReturnType<typeof many>): FloorPlan => ({ levels: [{ id: 'rdc', rooms, devices: [] }] });
    const [a, b] = [await tab(), await tab()];
    a.currentPlan();
    b.currentPlan();
    const full = [PLAN.levels[0].rooms[0], ...many(MAX_ROOMS - 1, 'x')];
    await a.setPlanDraft(level(full));
    const typed = [PLAN.levels[0].rooms[0], room('y', 'Bureau')];
    await b.setPlanDraft(level(typed));
    readAgain();
    expect([b.planFull(), b.currentPlan()!.levels[0].rooms]).toEqual([true, typed]);
    expect((await later((t) => t.planDraft()))!.levels[0].rooms).toEqual(full);
    await vi.waitFor(() => expect(a.planDraft()).not.toBeNull());
    await a.setPlanDraft(level(full.slice(0, -1))); // room made there: kept by itself
    readAgain();
    await vi.waitFor(() => expect(b.planFull()).toBe(false));
    expect((await later((t) => t.planDraft()))!.levels[0].rooms.map((r) => r.name)).toEqual([...full.slice(0, -1).map((r) => r.name), 'Bureau']);
  });

  it('trop de pièces : une pièce retirée ici fait la place', async () => {
    const [a, b] = [await tab(), await tab()];
    a.currentPlan();
    b.currentPlan();
    const level = (rooms: ReturnType<typeof room>[]): FloorPlan => ({ levels: [{ id: 'rdc', rooms, devices: [] }] });
    const full = [PLAN.levels[0].rooms[0], ...Array.from({ length: MAX_ROOMS - 1 }, (_, i) => room(`x${i}`, `x${i}`))];
    await a.setPlanDraft(level(full));
    const typed = [PLAN.levels[0].rooms[0], room('y', 'Bureau')];
    await b.setPlanDraft(level(typed));
    await b.setPlanDraft(level([typed[1]])); // Salon taken off: Bureau fits
    expect(b.planFull()).toBe(false);
    expect((await later((t) => t.planDraft()))!.levels[0].rooms.map((r) => r.name)).toEqual([...full.slice(1).map((r) => r.name), 'Bureau']);
  });

  it('deux gestes coup sur coup : le premier écrit ne défait pas le second à l’écran', async () => {
    const a = await tab();
    const one = a.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Salon', 1)] }] });
    const two = a.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Salon', 2)] }] });
    await one;
    expect(a.currentPlan()!.levels[0].rooms[0].x).toBe(2);
    await two;
    expect(a.currentPlan()!.levels[0].rooms[0].x).toBe(2);
  });

  it('non écrit (stockage plein) : dit, et gardé avec le changement suivant', async () => {
    const a = await tab();
    a.currentPlan();
    full = true;
    expect((await a.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Séjour')] }] })).kept).toBe(false);
    expect(a.planPersisted()).toBe(false);
    full = false;
    await a.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Séjour', 3)] }] });
    expect([a.planPersisted(), (await later((t) => t.planDraft()))!.levels[0].rooms[0]]).toEqual([true, room('p1', 'Séjour', 3)]);
  });
});

describe('tableau électrique', () => {
  it('un disjoncteur retiré dans l’un, un autre coupé dans l’autre : c’est le bon qui est coupé', async () => {
    const [a, b] = [await tab(), await tab()];
    a.currentPanel();
    b.currentPanel();
    await a.setPanelDraft(withBreakers([breaker('Lave-linge'), breaker('Prises')]));
    await b.setPanelDraft(withBreakers([breaker('Four'), breaker('Lave-linge', true), breaker('Prises')]));
    expect(breakers(b.currentPanel())).toEqual([breaker('Lave-linge', true), breaker('Prises')]);
    await a.setPanelDraft(null);
    expect(a.panelDraft()).toBeNull();
    expect(breakers((await tab()).currentPanel())).toHaveLength(3); // back to the household's
  });

  it('deux champs du même disjoncteur, et un ajout', async () => {
    const [a, b] = [await tab(), await tab()];
    a.currentPanel();
    b.currentPanel();
    const list = PANEL.boards[0].rows[0].breakers;
    await a.setPanelDraft(withBreakers([breaker('Four encastré'), ...list.slice(1), breaker('Cave')]));
    await b.setPanelDraft(withBreakers([breaker('Four', true), ...list.slice(1)]));
    expect(breakers(await later((t) => t.panelDraft())).map((c) => [c.label, c.off])).toEqual([['Four encastré', true], ['Lave-linge', false], ['Prises', false], ['Cave', false]]);
  });
});

it('notes relues pendant l’écriture : la page est redessinée avec le changement', async () => {
  const a = await tab();
  a.currentPanel();
  a.currentPlan();
  const list = PANEL.boards[0].rows[0].breakers;
  h.draws = 0;
  const panel = a.setPanelDraft(withBreakers(list.slice(1)));
  readAgain(); // drawn before it is sealed
  await panel;
  expect(h.draws).toBe(1);
  h.draws = 0;
  const plan = a.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [room('p1', 'Séjour')] }] });
  readAgain();
  await plan;
  expect(h.draws).toBe(1);
  await vi.waitFor(() => expect([breakers(a.currentPanel()).length, a.currentPlan()!.levels[0].rooms[0].name]).toEqual([2, 'Séjour']));
});

describe('tableau électrique : un second geste depuis l’écran resté en place', () => {
  const [four, wash, plugs] = PANEL.boards[0].rows[0].breakers;
  const two = async () => {
    const [a, b] = [await tab(), await tab()];
    a.currentPanel();
    b.currentPanel();
    return [a, b];
  };
  const names = (p: Panel | null) => breakers(p).map((c) => c.label);

  it('Four retiré là-bas, Lave-linge renommé puis retiré ici : Prises reste', async () => {
    const [a, b] = await two();
    await a.setPanelDraft(withBreakers([wash, plugs]));
    const shown = withBreakers([four, breaker('Machine'), plugs]);
    await b.setPanelDraft(shown, PANEL);
    expect(names(b.currentPanel())).toEqual(['Machine', 'Prises']);
    await b.setPanelDraft(withBreakers([four, plugs]), shown); // the rows were not redrawn
    expect(names(b.currentPanel())).toEqual(['Prises']);
  });

  it('Prises retiré là-bas, Cave ajouté : retirer ou couper Prises ici ne touche pas Cave', async () => {
    const [a, b] = await two();
    await a.setPanelDraft(withBreakers([four, wash, breaker('Cave')]));
    await b.setPanelDraft(withBreakers([four, wash]), PANEL);
    expect(names(b.currentPanel())).toEqual(['Four', 'Lave-linge', 'Cave']);
    const c = await tab();
    await c.setPanelDraft(withBreakers([four, wash, breaker('Prises', true)]), PANEL);
    expect(breakers(c.currentPanel())).toEqual([four, wash, breaker('Cave'), breaker('Prises', true)]);
  });

  /** As the card does it (panel-edit.ts). */
  const named = (c: Breaker, label: string) => {
    const out = { ...c };
    rename(out, label);
    return out;
  };
  const rated = (c: Breaker, amps: number) => ({ ...c, amps });

  it('renommé là-bas, son calibre changé ici, dernier de sa rangée ou non : une seule ligne, et le foyer ne reçoit que le nom', async () => {
    for (const i of [0, 2]) {
      const list = [four, wash, plugs];
      const [a, b] = await two();
      await a.setPanelDraft(withBreakers(list.map((c, j) => (j === i ? named(c, 'Renommé') : c))), PANEL);
      await b.setPanelDraft(withBreakers(list.map((c, j) => (j === i ? rated(c, 32) : c))), PANEL);
      expect(breakers(b.currentPanel()).map((c) => [c.label, c.amps])).toEqual(list.map((c, j) => (j === i ? ['Renommé', 32] : [c.label, 16])));
      expect(panelJson(b.currentPanel()!)).not.toContain('was');
      await b.setPanelDraft(null);
    }
  });

  it('le calibre d’abord, le nom ensuite ; un disjoncteur retiré avant lui ; deux noms différents : toujours une seule ligne', async () => {
    let [a, b] = await two();
    await a.setPanelDraft(withBreakers([four, wash, rated(plugs, 32)]), PANEL);
    await b.setPanelDraft(withBreakers([four, wash, named(plugs, 'Salon')]), PANEL);
    expect(breakers(b.currentPanel()).map((c) => [c.label, c.amps])).toEqual([['Four', 16], ['Lave-linge', 16], ['Salon', 32]]);
    await b.setPanelDraft(null);
    [a, b] = await two();
    await a.setPanelDraft(withBreakers([wash, named(plugs, 'Salon')]), PANEL);
    await b.setPanelDraft(withBreakers([four, wash, rated(plugs, 32)]), PANEL);
    expect(breakers(b.currentPanel()).map((c) => [c.label, c.amps])).toEqual([['Lave-linge', 16], ['Salon', 32]]);
    await b.setPanelDraft(null);
    [a, b] = await two();
    await a.setPanelDraft(withBreakers([four, wash, named(plugs, 'Salon')]), PANEL);
    await b.setPanelDraft(withBreakers([four, wash, named(plugs, 'Séjour')]), PANEL);
    expect(names(b.currentPanel())).toEqual(['Four', 'Lave-linge', 'Séjour']);
    // its first name given back there, under a tab that shows the new one
    const shown = b.currentPanel()!;
    await a.setPanelDraft(PANEL, shown);
    await b.setPanelDraft(withBreakers([four, wash, rated(breakers(shown)[2], 32)]), shown);
    expect(breakers(b.currentPanel()).map((c) => [c.label, c.amps])).toEqual([['Four', 16], ['Lave-linge', 16], ['Prises', 32]]);
  });

  it('deux disjoncteurs du même nom, le premier renommé là-bas : c’est lui qui change ici', async () => {
    const twins = withBreakers([plugs, plugs]);
    (h.ds as { meta: { electric_panel: Panel } }).meta.electric_panel = twins;
    const [a, b] = await two();
    await a.setPanelDraft(withBreakers([named(plugs, 'Salon'), plugs]), twins);
    await b.setPanelDraft(withBreakers([rated(plugs, 32), plugs]), twins);
    expect(breakers(b.currentPanel()).map((c) => [c.label, c.amps])).toEqual([['Salon', 32], ['Prises', 16]]);
  });

  const amps = (p: Panel | null) => breakers(p).map((c) => `${c.label} ${c.amps}`);
  const household = (list: Breaker[]) => ((h.ds as { meta: { electric_panel: Panel } }).meta.electric_panel = withBreakers(list));

  it('un seul onglet, le nom du foyer retapé puis le calibre changé : une seule ligne', async () => {
    const renamed = withBreakers([four, named(plugs, 'Salon')]);
    household([four, plugs]);
    await (await tab()).setPanelDraft(renamed);
    household([four, breaker('Salon')]); // saved for the household, then collected
    const b = await tab();
    b.currentPanel();
    await vi.waitFor(() => expect(b.panelDraft()).not.toBeNull());
    let shown = b.currentPanel()!; // the card is not redrawn after a name (panel-edit.ts)
    const change = async (c: Breaker) => {
      const next = withBreakers([four, c]);
      await b.setPanelDraft(next, shown);
      shown = next;
    };
    await change(named(breakers(shown)[1], 'Salonn'));
    await change(named(breakers(shown)[1], 'Salon'));
    expect(b.panelDraft()).toBeNull();
    await change(rated(breakers(shown)[1], 32));
    expect(amps(b.currentPanel())).toEqual(['Four 16', 'Salon 32']);
  });

  it('retour au tableau du foyer là-bas, calibre changé ici avant le redessin : une seule ligne', async () => {
    const renamed = withBreakers([four, named(plugs, 'Salon')]);
    household([four, breaker('Salon')]);
    const [a, b] = await two();
    await a.setPanelDraft(null);
    await b.setPanelDraft(withBreakers([four, rated(breakers(renamed)[1], 32)]), renamed);
    expect(amps(b.currentPanel())).toEqual(['Four 16', 'Salon 32']);
  });

  it('un ancien nom repris par un nouveau disjoncteur : le changement ne va pas à un autre, montré ici lui aussi', () => {
    const salon = named(plugs, 'Salon');
    const change = (seen: Breaker[], i: number, now: Breaker[]) => amps(merge(withBreakers(seen), withBreakers(seen.map((c, j) => (j === i ? rated(c, 32) : c))), withBreakers(now)));
    expect(change([plugs, salon], 0, [salon])).toEqual(['Salon 16', 'Prises 32']); // the new « Prises » taken off there
    expect(change([salon, plugs], 0, [{ ...plugs, off: true }])).toEqual(['Prises 16', 'Salon 32']); // « Salon » taken off there
    expect(change([salon, named(plugs, 'Cuisine')], 0, [named(plugs, 'Cuisine')])).toEqual(['Cuisine 16', 'Salon 32']);
    expect(change([salon, named(plugs, 'Cuisine')], 0, [named(salon, 'Séjour'), named(plugs, 'Cuisine')])).toEqual(['Séjour 32', 'Cuisine 16']); // two that had the same name
    expect(change([salon], 0, [{ ...salon, off: true }])).toEqual(['Salon 32']); // itself, changed there too
    expect(change([plugs, breaker('Salon')], 0, [salon])).toEqual(['Salon 32']); // the other « Salon » taken off, its name given to this one
    expect(change([named(wash, 'Salon'), plugs], 0, [salon])).toEqual(['Salon 16', 'Salon 32']); // taken off there, « Prises » named « Salon »
  });

  it('plus loin, deux disjoncteurs possibles, là-bas ou ici : ajouté, jamais mis au hasard', () => {
    const change = (seen: Breaker[], i: number, now: Breaker[]) => amps(merge(withBreakers(seen), withBreakers(seen.map((c, j) => (j === i ? rated(c, 32) : c))), withBreakers(now)));
    // two that were « Prises » there
    expect(change([four, wash, plugs], 2, [named(plugs, 'Salon'), named(plugs, 'Bureau')])).toEqual(['Salon 16', 'Bureau 16', 'Prises 32']);
    // two « Prises » here, one left there under another name
    expect(change([four, plugs, plugs], 1, [named(plugs, 'Salon')])).toEqual(['Salon 16', 'Prises 32']);
  });

  it('modifié là-bas, retiré ici : gardé, et montré', async () => {
    const [a, b] = await two();
    await a.setPanelDraft(withBreakers([four, wash, breaker('Prises', true)]));
    await b.setPanelDraft(withBreakers([four, wash]), PANEL);
    expect(breakers(b.currentPanel())).toEqual([four, wash, breaker('Prises', true)]);
  });

  it('au-delà des limites avec l’autre onglet : dit, la saisie reste, et part dès qu’il y a la place', async () => {
    const [a, b] = await two();
    const more = Array.from({ length: MAX_BREAKERS - 3 }, (_, i) => breaker(`c${i}`));
    await a.setPanelDraft(withBreakers([four, wash, plugs, ...more]));
    const typed = withBreakers([four, wash, plugs, breaker('Cave')]);
    await b.setPanelDraft(typed, PANEL);
    readAgain();
    expect([b.panelFull(), b.currentPanel()]).toEqual([true, typed]);
    expect(breakers(await later((t) => t.panelDraft()))).toHaveLength(MAX_BREAKERS);
    h.replaced = 'panel-draft'; // a file taken up here: what was not kept goes, the file is shown
    readAgain();
    h.replaced = '';
    expect(b.panelFull()).toBe(false);
    await vi.waitFor(() => expect(breakers(b.currentPanel())).toHaveLength(MAX_BREAKERS));
  });

  it('au-delà des limites, puis la place faite là-bas : gardée d’elle-même', async () => {
    const [a, b] = await two();
    const more = Array.from({ length: MAX_BREAKERS - 3 }, (_, i) => breaker(`c${i}`));
    await a.setPanelDraft(withBreakers([four, wash, plugs, ...more]));
    await b.setPanelDraft(withBreakers([four, wash, plugs, breaker('Cave')]), PANEL);
    await a.setPanelDraft(withBreakers([four, wash, plugs, ...more.slice(1)])); // room made there: kept by itself
    readAgain();
    await vi.waitFor(() => expect(b.panelFull()).toBe(false));
    expect(names(await later((t) => t.panelDraft()))).toEqual(['Four', 'Lave-linge', 'Prises', ...more.slice(1).map((c) => c.label), 'Cave']);
  });

  it('au-delà des limites : une ligne retirée ici fait la place', async () => {
    const [a, b] = await two();
    const more = Array.from({ length: MAX_BREAKERS - 3 }, (_, i) => breaker(`c${i}`));
    await a.setPanelDraft(withBreakers([four, wash, plugs, ...more]));
    const typed = withBreakers([four, wash, plugs, breaker('Cave')]);
    await b.setPanelDraft(typed, PANEL);
    await b.setPanelDraft(withBreakers([wash, plugs, breaker('Cave')]), typed);
    expect(b.panelFull()).toBe(false);
    expect(names(await later((t) => t.panelDraft()))).toEqual(['Lave-linge', 'Prises', ...more.map((c) => c.label), 'Cave']);
  });
});

describe('heures creuses', () => {
  const night: TypedRange = { from: 1320, to: 360 };
  const noon: TypedRange = { from: 720, to: 840 };
  it('une plage saisie dans chaque onglet : les deux restent, la même une seule fois ; effacer ne retire que ce qui est montré', async () => {
    const [a, b] = [await tab(), await tab()];
    await a.setTypedRanges([night], []);
    await b.setTypedRanges([night, noon], []);
    expect(await a.typedRangesOf(h.ds as never)).toEqual([night, noon]);
    await a.setTypedRanges([], [night]);
    expect(await b.typedRangesOf(h.ds as never)).toEqual([noon]);
  });
  it('trop de plages avec celles de l’autre onglet : rien n’est changé, et c’est dit', async () => {
    const [a, b] = [await tab(), await tab()];
    const there = Array.from({ length: MAX_RANGES }, (_, i) => ({ from: i * 60, to: i * 60 + 30 }));
    await a.setTypedRanges(there, []);
    expect(await b.setTypedRanges([night], [])).toBe('full');
    expect(await b.typedRangesOf(h.ds as never)).toEqual(there);
  });
  it('non écrites (stockage plein) : gardées jusqu’au verrouillage', async () => {
    const a = await tab();
    full = true;
    expect(await a.setTypedRanges([night], [])).toBe(false);
    expect(await a.typedRangesOf(h.ds as never)).toEqual([night]);
  });
});

describe('localisation', () => {
  it('la commune tapée dans l’un, la latitude dans l’autre', async () => {
    const roof = { name: '', azimuth: '', tilt: '', kwc: '', loss: '' };
    const empty: LocationDraft = { commune: '', lat: '', lon: '', precision: '2', roofs: [roof] };
    const [a, b] = [await tab(), await tab()];
    await a.keepLocationDraft(empty, { ...empty, commune: 'Ville-Exemple' });
    await b.keepLocationDraft(empty, { ...empty, lat: '45,7' });
    expect(b.locationDraft()).toEqual({ ...empty, commune: 'Ville-Exemple', lat: '45,7' });
    await a.keepLocationDraft({ ...empty, commune: 'Ville-Exemple' }, { ...empty, commune: 'Ville-Exemple', roofs: [roof, { ...roof, name: 'Abri' }] });
    expect(a.locationDraft()).toEqual({ ...empty, commune: 'Ville-Exemple', lat: '45,7', roofs: [roof, { ...roof, name: 'Abri' }] });
    await a.keepLocationDraft(null, null);
    expect((await tab()).locationDraft()).toBeNull();
  });
});

describe('enregistrer pour le foyer', () => {
  /** Real locks between the two tabs, whatever the Node running this. */
  function withLocks() {
    let held: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_: string, _o: object, act: () => Promise<unknown>) => (held = held.then(act, act)) } });
  }
  it('l’ajout qu’un autre onglet est en train d’écrire part avec : tableau, plan, bois, heures creuses', async () => {
    withLocks();
    const [a, b] = [await tab(), await tab()];
    a.currentPanel();
    a.currentPlan();
    const list = PANEL.boards[0].rows[0].breakers;
    // pressed in a while b is still sealing: a still shows the household's version
    void b.setPanelDraft(withBreakers([...list, breaker('Cave')]), PANEL);
    expect(breakers(await a.panelToSend())).toHaveLength(4);
    void b.setPlanDraft({ levels: [{ ...PLAN.levels[0], rooms: [...PLAN.levels[0].rooms, room('p2', 'Cuisine')] }] });
    expect((await a.planToSend()).levels[0].rooms).toHaveLength(2);
    void b.changeWood((now) => ({ ...now, purchases: [{ day: '2026-10-01', steres: 2, species: 'chene', moisture: 20, price: 180 }] }));
    expect((await a.woodToSend()).purchases).toHaveLength(1);
    void b.setTypedRanges([{ from: 1320, to: 360 }], []);
    expect(await a.rangesToSend(h.ds as never)).toHaveLength(1);
  });
  it('rien sur cet appareil : la version du foyer', async () => {
    const a = await tab();
    expect([await a.panelToSend(), await a.planToSend()]).toEqual([PANEL, PLAN]);
  });
  it('localisation : ce qui est tapé pendant l’envoi, ici ou à côté, n’est pas effacé avec le brouillon envoyé', async () => {
    const roof = { name: '', azimuth: '', tilt: '', kwc: '', loss: '' };
    const typed: LocationDraft = { commune: 'Ville-Exemple', lat: '45,7', lon: '4,8', precision: '2', roofs: [roof] };
    const [a, b] = [await tab(), await tab()];
    const sent = (await a.keepLocationDraft(null, typed))!;
    await b.keepLocationDraft(typed, { ...typed, commune: 'Ville-Exemple-sur-Test' });
    expect(await a.dropSentDraft(sent)).toBe(true);
    expect(a.locationDraft()?.commune).toBe('Ville-Exemple-sur-Test');
    expect(await b.dropSentDraft(a.locationDraft()!)).toBe(false); // all of it was sent: nothing left
    expect(b.locationDraft()).toBeNull();
  });
});

describe('merge', () => {
  it('rien d’autre écrit entre-temps : exactement ce qui est tapé ; rien de tapé : ce que l’appareil garde', () => {
    const [seen, typed] = [{ l: [1, 2], a: 'x' }, { l: [2, 3, 4] }];
    expect(merge<object>(seen, typed, seen)).toBe(typed);
    expect(merge<object>(seen, seen, typed)).toBe(typed);
    expect(merge<object>(seen, typed, { ...seen, b: 1 })).toEqual({ l: [2, 3, 4], b: 1 });
  });
  it('déjà renommé pour le foyer ici, renommé pareil dans un onglet plus ancien : un seul disjoncteur', () => {
    const [seen, typed] = [[{ label: 'Four', a: 16 }, { label: 'Salon', a: 16 }], [{ label: 'Four', a: 16 }, { label: 'Salon', a: 32 }]];
    expect(merge<object[]>(seen, typed, [{ label: 'Four', a: 16 }, { label: 'Salon', was: 'Prises', a: 16 }]).map((b) => `${(b as { label: string }).label} ${(b as { a: number }).a}`)).toEqual(['Four 16', 'Salon 32']);
  });
  it('retiré là-bas, changé ici : gardé', () => {
    expect(merge([{ id: 'a', x: 1 }], [{ id: 'a', x: 2 }], [])).toEqual([{ id: 'a', x: 2 }]);
    expect(merge([{ x: 1 }, { x: 5 }], [{ x: 2 }, { x: 5 }], [{ x: 5 }])).toEqual([{ x: 5 }, { x: 2 }]);
  });
});
