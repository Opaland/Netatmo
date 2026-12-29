// #1118: the demo keeps its own device settings. What is typed on the made-up home neither shows
// nor replaces the plan, the budget, the CO₂ factor or the shutter evenings of the real one.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ source: 'data' }));
vi.mock('./app', () => ({
  get ds() {
    const rooms = [{ id: 'r-salon', name: 'Salon', category: 'heating' }];
    const records = [{ day: '2026-01-05', room: 'r-salon', cat: 'heating', kwh: 1 }];
    const temps = new Map([['r-salon', new Map([['2026-01-05', [18, 19]]])]]);
    return { source: h.source, linky: new Map([['2026-01-01', 1]]), meta: { rooms, last_day: '2026-01-05' }, records, temps, station: null };
  },
  get state() {
    return {};
  },
  activeRooms: () => [],
  onLock: () => {},
  onDatasetLoaded: () => {},
  rawDataset: () => null,
  rerender: () => {},
}));
vi.mock('./charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => {}, fmtKwh: String }));
vi.mock('./tenant', () => ({ tenant: () => ({ on: false }) }));
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });

const { LS_BUDGET, LS_BUDGET_SCOPE, LS_CO2, LS_PLAN, CO2_DEFAULT, budgetPref, budgetScopePref, co2Factor, planPref, sourceKey, writePref } = await import('./money');
const { DEMO_BUDGET, DEMO_PLAN, billBudget, billPlan } = await import('./views/bill-state');
const { loadNotes, saveNotes } = await import('./shutters');
const { cardHandlers, dispatch } = await import('./events');
const { mountColdSettings } = await import('./views/coldalert');
await import('./views/budget'); // registers the fields of ⚙ Objectifs
/** What the visitor types in a field of the settings. */
const typed = (id: string, value: string) => dispatch(cardHandlers(), 'change', { id, value });

const real = { monthly: 97, month: 6, count: 11 };

describe('device settings of the demo (#1118)', () => {
  beforeEach(() => {
    mem.clear();
    h.source = 'data';
    writePref(LS_PLAN, JSON.stringify(real));
    writePref(LS_BUDGET, '1234');
    writePref(LS_BUDGET_SCOPE, 'home');
    writePref(LS_CO2, '0.08');
    saveNotes(['2026-01-05'], 'data');
  });

  it('the real home keeps the names it had', () => {
    expect(billPlan()).toEqual(real);
    expect(billBudget()).toEqual({ budget: 1234, scope: 'home' });
    expect([planPref('data'), budgetPref('data'), budgetScopePref('data'), co2Factor('data')]).toEqual([real, 1234, 'home', 0.08]);
  });

  it('the demo never shows them', () => {
    h.source = 'demo';
    expect(billPlan()).toEqual(DEMO_PLAN);
    expect(billBudget()).toEqual({ budget: DEMO_BUDGET, scope: 'home' });
    expect(co2Factor('demo')).toBe(CO2_DEFAULT);
    expect(loadNotes('demo')).toEqual([]);
  });

  it('what is typed in the demo does not replace them', () => {
    writePref(sourceKey(LS_PLAN, 'demo'), JSON.stringify({ monthly: 500, month: 1, count: 12 }));
    writePref(sourceKey(LS_BUDGET, 'demo'), '50');
    saveNotes(['2026-02-02'], 'demo');
    expect(planPref('data')).toEqual(real);
    expect(budgetPref('data')).toBe(1234);
    expect(loadNotes('data')).toEqual(['2026-01-05']);
    expect(loadNotes('demo')).toEqual(['2026-02-02']);
  });

  it('the fields of the settings write in the demo’s own names', () => {
    h.source = 'demo';
    vi.stubGlobal('document', { getElementById: () => null });
    typed('budget-input', '50');
    typed('budget-scope', 'heat');
    typed('co2-input', '0.5');
    typed('plan-monthly', '');
    expect([planPref('data'), budgetPref('data'), budgetScopePref('data'), co2Factor('data')]).toEqual([real, 1234, 'home', 0.08]);
    expect([billPlan(), budgetPref('demo'), co2Factor('demo')]).toEqual([null, 50, 0.5]);
  });

  it('#1170: the draft of the cold alert tried in the demo is not the real one', () => {
    /** ⚙ Alerte froid prolongé, drawn on a made-up card: what it shows, and its threshold changed. */
    const cold = () => {
      const on = new Map<string, (e: unknown) => void>();
      const card = {
        isConnected: true,
        hidden: true,
        innerHTML: '',
        querySelector: (s: string) => ({ addEventListener: (_: string, f: (e: unknown) => void) => on.set(s, f), focus: () => {} }),
        querySelectorAll: () => [],
      };
      mountColdSettings(card as unknown as HTMLElement, () => 'x/y');
      const shown = () => /value="(\d+)" selected/.exec(String(card.innerHTML))?.[1];
      return { shown, pick: (v: string) => on.get('#cold-threshold')!({ target: { value: v } }) };
    };
    cold().pick('16');
    h.source = 'demo';
    expect(cold().shown()).toBe('14'); // the default, not the real draft
    cold().pick('12');
    expect(cold().shown()).toBe('12');
    h.source = 'data';
    expect(cold().shown()).toBe('16');
  });
});
