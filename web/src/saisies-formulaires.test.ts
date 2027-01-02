// #1190: the cards « Heures creuses », « Radiateurs arrêtés » and « Alerte froid » over a made-up page: what is
// refused stays in its form whatever page is seen meanwhile, and a gesture starts from what the device holds.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_RANGES } from './offpeak';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  get length() {
    return mem.size;
  },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});
vi.stubGlobal('document', { baseURI: 'https://exemple.github.io/', getElementById: () => null, addEventListener: () => {}, documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#123456' }));
vi.stubGlobal('CSS', { escape: String });
vi.mock('./settings', async (original) => ({ ...(await original<object>()), hasToken: () => true, putSecret: async (_r: string, _n: string, value: string) => void h.sent.push(value), saveHouseholdSecret: async (_r: string, _n: string, value: string) => (h.sent.push(value), { removedPlain: false }), plainVariable: async () => null }));
vi.mock('./tariff-note', async (original) => ({ ...(await original<object>()), explainHtml: (typed: unknown[]) => (typed.length ? '<button id="hc-explain"></button>' : '') }));
vi.mock('./views/settings', () => ({ scopeTag: () => '' }));
const h = vi.hoisted(() => ({ sent: [] as string[] }));

const app = await import('./app');
const { makeFile } = await import('./carried');
const { isNoteKey } = await import('./sealed-notes');
const { refusedForm, setTypedRanges, typedRangesOf } = await import('./views/offpeak-state');
const { mountOffPeak } = await import('./views/offpeak-card');
const { mountStopped } = await import('./views/stopped');
const { mountColdSettings } = await import('./views/coldalert');
const { COLD_MAX_ROOMS } = await import('./cold');

const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const room = (id: string, name: string) => ({ id, name, category: 'heating' });
const open = () =>
  app.setDataset({
    source: 'data', key, meta: { rooms: [room('r1', 'Salon'), room('r2', 'Bureau'), room('r3', 'Cuisine')], years: [2026], updated: '', last_day: '2026-11-08' },
    records: ['r1', 'r2', 'r3'].map((r) => ({ day: '2026-11-08', room: r, kwh: 1, t1: 1, t2: 0, base: 0 })), tariffs: new Map(), temps: new Map(['r1', 'r2', 'r3'].map((r) => [r, new Map([['2026-11-08', [18, 18, 18]]])])),
    weather: null, indoor: new Map(), linky: new Map(), offers: new Map(), pmax: new Map(), station: null,
  } as never);
type El = { value: string; checked: boolean; dataset: Record<string, string>; on: Record<string, (e: unknown) => void>; [k: string]: unknown };
/** A page of one card: a control found by its selector once the card has drawn it, its handlers kept. */
function page() {
  let text = '';
  let els = new Map<string, El>();
  const el = (sel: string, value = '', dataset = {}): El => {
    const e: El = { value, checked: false, dataset, on: {}, addEventListener: (k: string, f: (e: unknown) => void) => void (e.on[k] = f), focus: () => {}, closest: () => null };
    els.set(sel, e);
    return e;
  };
  const rows: { querySelector: (s: string) => El }[] = [];
  const card = {
    isConnected: true, hidden: false, removeAttribute: () => {}, remove: () => {},
    get innerHTML() {
      return text;
    },
    set innerHTML(v: string) {
      text = String(v);
      els = new Map();
      rows.length = 0;
      for (const r of text.split('data-hc-row=').slice(1)) {
        const f = new Map(['from', 'to', 'since'].map((k) => [k, el(`${rows.length}-${k}`, new RegExp(`data-hc="${k}" value="([^"]*)"`).exec(r)![1])]));
        f.set('season', el(`${rows.length}-season`, /<option value="(\w*)" selected/.exec(r)?.[1] ?? ''));
        rows.push({ querySelector: (s) => f.get(/data-hc="(\w+)"/.exec(s)![1])! });
      }
    },
    querySelector: (s: string) => els.get(s) ?? (s.startsWith('#') && text.includes(`id="${s.slice(1)}"`) ? el(s) : null),
    querySelectorAll: (s: string) => {
      if (s === '[data-hc-row]') return rows;
      const name = /^\[data-([\w-]+)\]$/.exec(s)?.[1];
      if (!name) return [];
      const prop = name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
      return [...text.matchAll(new RegExp(`data-${name}="([^"]*)"`, 'g'))].map(([, v]) => els.get(`${name}=${v}`) ?? el(`${name}=${v}`, '', { [prop]: v }));
    },
  };
  return { card: card as unknown as HTMLElement, text: () => text, rows, press: (s: string) => (card.querySelector(s) as El).on.click({}), get: (s: string) => els.get(s)! };
}
const REPO = () => 'compte/depot';

beforeEach(() => {
  app.setDataset(null);
  mem.clear();
  h.sent.length = 0;
  open();
});

describe('heures creuses refusées', () => {
  const shown = async () => {
    const p = page();
    mountOffPeak(p.card, REPO);
    await vi.waitFor(() => expect(p.rows.length).toBeGreaterThan(0));
    return p;
  };
  const type = (p: ReturnType<typeof page>, i: number, v: Record<string, string>) => Object.entries(v).forEach(([k, x]) => (p.rows[i].querySelector(`[data-hc="${k}"]`).value = x));
  const values = (p: ReturnType<typeof page>) => p.rows.map((r) => ['from', 'to'].map((k) => r.querySelector(`[data-hc="${k}"]`).value).join('-')).filter((x) => x !== '-');

  it('une fin oubliée : la plage juste d’à côté reste dans le formulaire, après un changement de page aussi', async () => {
    const p = await shown();
    type(p, 0, { from: '22:00', to: '06:00' });
    type(p, 1, { from: '12:30' });
    p.press('#hc-save');
    expect(p.text()).toContain('Plage non enregistrée');
    expect(values(p)).toEqual(['22:00-06:00', '12:30-']);
    const again = await shown();
    expect([values(again), again.text().includes('Plage non enregistrée')]).toEqual([['22:00-06:00', '12:30-'], true]);
    type(again, 1, { to: '14:30' });
    again.press('#hc-save');
    await vi.waitFor(() => expect(again.text()).toContain('Plages enregistrées'));
    expect(await typedRangesOf(app.ds!)).toEqual([{ from: 1320, to: 360 }, { from: 750, to: 870 }]);
    expect((await shown()).text()).not.toContain('Plage non enregistrée');
  });

  it('trop de plages avec un autre onglet : affichées encore après un changement de page, dites par le fichier de saisies, oubliées au verrouillage', async () => {
    const p = await shown();
    await setTypedRanges(Array.from({ length: MAX_RANGES }, (_, i) => ({ from: i * 60, to: i * 60 + 30 })), []); // the other tab
    type(p, 0, { from: '22:00', to: '06:00' });
    p.press('#hc-save');
    await vi.waitFor(() => expect(String((p.card.querySelector('#hc-msg') as unknown as El).innerHTML)).toContain('Plages non enregistrées'));
    const again = await shown();
    expect(again.text()).toContain('Plages non enregistrées');
    expect(values(again)).toEqual(['22:00-06:00']);
    expect((await makeFile({ source: 'data', key }, '2026-12-30')).unkept).toEqual(['Heures creuses saisies']);
    app.setDataset(null);
    expect(refusedForm()).toBeNull();
    open();
    const fresh = await shown();
    expect([values(fresh).length, fresh.text().includes('non enregistrées')]).toEqual([MAX_RANGES, false]);
    expect((await makeFile({ source: 'data', key }, '2026-12-30')).unkept).toEqual([]);
  });

  it('faire expliquer, les plages effacées à côté : rien n’est envoyé, le formulaire est redessiné vide', async () => {
    const night = { from: 1320, to: 360, since: '2026-11-01' };
    await setTypedRanges([night], []);
    const p = await shown();
    p.press('#hc-explain');
    await vi.waitFor(() => expect(p.text()).toContain('scellé en secret'));
    expect(h.sent).toHaveLength(1);
    const kept = new Map(mem);
    mem.clear(); // the other tab
    p.press('#hc-explain');
    await vi.waitFor(() => expect(p.text()).not.toContain('Envoi chiffré'));
    await vi.waitFor(() => expect(p.rows.length).toBeGreaterThan(0));
    expect([kept.size, h.sent.length, values(p), p.text().includes('hc-explain')]).toEqual([1, 1, [], false]);
    expect(p.text()).toContain('Rien n’a été envoyé'); // #1241
  });
});

describe('deux onglets, réglages gardés en clair', () => {
  const STOPPED = 'intuis-history:stopped-draft';
  const COLD = 'intuis-history:cold-draft';
  const there = (r: string) => ({ room: r, from: '2026-10-01', reason: 'poele', label: '' });

  it('radiateur déclaré arrêté dans l’autre onglet : en déclarer un ici ne l’efface pas, et le foyer reçoit les deux', async () => {
    const p = page();
    mountStopped(p.card, REPO);
    mem.set(STOPPED, JSON.stringify([there('r1')])); // the other tab
    for (const [s, v] of [['#stop-room', 'r2'], ['#stop-from', '2026-10-05'], ['#stop-reason', 'poele'], ['#stop-label', '']]) (p.card.querySelector(s) as unknown as El).value = v;
    p.press('#stop-add');
    expect((JSON.parse(mem.get(STOPPED)!) as { room: string }[]).map((s) => s.room)).toEqual(['r1', 'r2']);
    mountStopped(p.card, REPO);
    mem.set(STOPPED, JSON.stringify([there('r1'), there('r2'), there('r3')]));
    p.press('#stop-save');
    await vi.waitFor(() => expect(h.sent).toHaveLength(1));
    expect((JSON.parse(h.sent[0]) as unknown[]).length).toBe(3);
  });

  it('alerte froid : le seuil choisi à côté reste quand une pièce est ajoutée ici', () => {
    const p = page();
    mountColdSettings(p.card, REPO);
    mem.set(COLD, JSON.stringify({ threshold: 16, days: 2, rooms: ['r1'] })); // the other tab
    const box = p.get('cold-room=r2');
    expect(box).toBeDefined();
    box.checked = true;
    box.on.change({});
    expect(JSON.parse(mem.get(COLD)!)).toEqual({ threshold: 16, days: 2, rooms: ['r1', 'r2'] });
  });

  it('alerte froid : la limite atteinte à côté est dite, la case ne se décoche pas sans un mot (#1241)', () => {
    // more bedrooms than the limit: the only way to reach it
    const many = Array.from({ length: COLD_MAX_ROOMS + 2 }, (_, i) => `p${i}`);
    app.setDataset({
      source: 'data', key, meta: { rooms: many.map((r) => room(r, r)), years: [2026], updated: '', last_day: '2026-11-08' },
      records: many.map((r) => ({ day: '2026-11-08', room: r, kwh: 1, t1: 1, t2: 0, base: 0 })), tariffs: new Map(), temps: new Map(many.map((r) => [r, new Map([['2026-11-08', [18, 18, 18]]])])),
      weather: null, indoor: new Map(), linky: new Map(), offers: new Map(), pmax: new Map(), station: null,
    } as never);
    const p = page();
    mountColdSettings(p.card, REPO);
    mem.set(COLD, JSON.stringify({ threshold: 14, days: 1, rooms: many.slice(0, COLD_MAX_ROOMS) })); // the other tab
    const box = p.get(`cold-room=${many.at(-1)}`);
    box.checked = true;
    box.on.change({});
    expect(p.text()).toMatch(/pièces au plus\s: un autre onglet/);
  });

  it('alerte froid : à la limite dans ce seul onglet, aucun autre onglet n’est accusé (#1241)', () => {
    // more bedrooms than the limit: the only way to reach it
    const many = Array.from({ length: COLD_MAX_ROOMS + 2 }, (_, i) => `p${i}`);
    app.setDataset({
      source: 'data', key, meta: { rooms: many.map((r) => room(r, r)), years: [2026], updated: '', last_day: '2026-11-08' },
      records: many.map((r) => ({ day: '2026-11-08', room: r, kwh: 1, t1: 1, t2: 0, base: 0 })), tariffs: new Map(), temps: new Map(many.map((r) => [r, new Map([['2026-11-08', [18, 18, 18]]])])),
      weather: null, indoor: new Map(), linky: new Map(), offers: new Map(), pmax: new Map(), station: null,
    } as never);
    mem.set(COLD, JSON.stringify({ threshold: 14, days: 1, rooms: many.slice(0, COLD_MAX_ROOMS) }));
    const p = page();
    mountColdSettings(p.card, REPO);
    const box = p.get(`cold-room=${many.at(-1)}`);
    box.checked = true;
    box.on.change({});
    expect(p.text()).toContain(`${COLD_MAX_ROOMS} pièces au plus`);
    expect(p.text()).not.toContain('autre onglet');
  });

  it('l’autre onglet les relit : leurs noms sont ceux de saisies', () => {
    expect([STOPPED, COLD, `${COLD}:demo`].map((k) => [isNoteKey(k, 'data'), isNoteKey(k, 'demo')])).toEqual([[true, false], [true, false], [false, true]]);
  });
});
