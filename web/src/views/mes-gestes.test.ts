// « Mes gestes », the form: « Geste noté. » only when it was (#1190: the other tab may have just filled the list).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Act, MAX_ACTS } from '../mes-gestes';

const h = vi.hoisted(() => ({
  kept: [] as unknown[],
  ds: { source: 'data', key: null, records: [], tariffs: new Map(), weather: null, meta: { rooms: [], first_day: '2025-01-01', last_day: '2026-11-08' } },
}));
vi.mock('../app', async () => {
  const { DatasetDoc } = await import('../loader');
  return { ds: h.ds, state: {}, rawDataset: () => h.ds, activeRooms: () => [], datasetDoc: (load: (d: object) => Promise<unknown>) => new DatasetDoc(load), onDatasetLoaded: () => undefined, onLock: () => undefined, rerender: () => undefined };
});
vi.mock('../local-store', () => ({
  loadNote: async () => h.kept,
  noteKept: () => true,
  updateNote: async (_n: string, _s: string, _k: null, _v: unknown, _f: unknown, change: (now: unknown[]) => unknown[]) => ({ value: (h.kept = change(h.kept)), kept: true }),
}));

const el = () => ({ value: '', textContent: '', innerHTML: '', hidden: false, isConnected: true, removeAttribute: () => undefined, focus: () => undefined });
let fields: Record<string, ReturnType<typeof el>>;
vi.stubGlobal('document', { documentElement: {}, getElementById: (id: string) => (fields[id] ??= el()), querySelector: () => null });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const { mountActs } = await import('./mes-gestes');
const { cardHandlers, dispatch } = await import('../events');

const acts = (n: number): Act[] => Array.from({ length: n }, (_, i) => ({ id: `g${i + 1}`, day: '2025-03-01', kind: 'offre', note: `n${i}`, seen: true }) as Act);
const type = () => {
  fields['act-day'].value = '2026-11-01';
  fields['act-kind'].value = 'consigne';
  fields['act-note'].value = 'salon à 19 °C';
};
beforeEach(() => {
  fields = Object.fromEntries(['act-day', 'act-kind', 'act-note', 'acts-msg', 'acts-form'].map((k) => [k, el()]));
});
const save = async () => {
  type();
  dispatch(cardHandlers(), 'click', { id: 'act-save', dataset: {} });
  await vi.waitFor(() => expect(fields['acts-msg'].textContent).not.toBe(''));
};

describe('noter un geste', () => {
  it('l’autre onglet vient de remplir la liste : c’est dit, et la saisie reste', async () => {
    h.kept = acts(MAX_ACTS - 1);
    await mountActs(el() as unknown as HTMLElement);
    h.kept = acts(MAX_ACTS); // the other tab
    await save();
    expect(fields['acts-msg'].textContent).toMatch(/^Geste non noté\. La liste est pleine/);
    expect([fields['act-day'].value, fields['act-note'].value]).toEqual(['2026-11-01', 'salon à 19 °C']);
    expect(h.kept).toHaveLength(MAX_ACTS);
    // one taken off: the same press notes it
    h.kept = acts(MAX_ACTS - 1);
    fields['acts-msg'].textContent = '';
    dispatch(cardHandlers(), 'click', { id: '', dataset: { actDel: 'g1' } });
    await vi.waitFor(() => expect(h.kept).toHaveLength(MAX_ACTS - 2));
    await save();
    expect(fields['acts-msg'].textContent).toBe('Geste noté.');
    expect(fields['act-note'].value).toBe('');
  });
});
