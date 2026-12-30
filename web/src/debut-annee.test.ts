// #1166: a few days do not decide the year. The year-end projection and the budget in the first days
// of January: neither an alarm from one cold day, nor « 0 € » or « NaN € » when nothing can be said.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DayRecord, type Meta, addDays } from './aggregate';
import { NO_PRICES, projectYear } from './analysis';

const h = vi.hoisted(() => ({ ds: null as unknown, state: null as unknown }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  activeRooms: () => [],
  onLock: () => {},
  onDatasetLoaded: () => {},
  rawDataset: () => null,
  rerender: () => {},
}));
vi.mock('./charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => {}, fmtKwh: String }));
vi.mock('./tenant', () => ({ tenant: () => ({ on: false, leaseFrom: null, leaseTo: null }) }));
const todo = vi.hoisted(() => [] as { key: string }[]);
vi.mock('./views/todo', () => ({ addTodo: (x: { key: string }) => todo.push(x) }));
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });

const { LS_BUDGET, LS_BUDGET_ALERT } = await import('./money');
const { budgetCard, fillGoals, fillHome } = await import('./views/budget');

const days = (from: string, to: string, kwh: (d: string) => number): DayRecord[] => {
  const out: DayRecord[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push({ day, room: 'a', cat: 'heating', kwh: kwh(day) });
  return out;
};
/** 20 kWh a day in 2024 and 2025 (7 300 kWh in 2025), `now` in 2026. */
const home = (last: string, now: number) => days('2024-01-01', last, (d) => (d < '2026-01-01' ? 20 : now));

describe('projectYear in the first days', () => {
  const rest = (last: string) => (days('2024-01-01', '2024-12-31', () => 20).filter((r) => r.day.slice(5) > last.slice(5)).length * 20 + days('2025-01-01', '2025-12-31', () => 20).filter((r) => r.day.slice(5) > last.slice(5)).length * 20) / 2;
  it.each(['2026-01-01', '2026-01-02', '2026-01-29'])('au %s : ce qui est relevé, plus le reste des années passées, sans rythme', (last) => {
    const p = projectYear(home(last, 50), last)!;
    expect(p.projected).toBeCloseTo(p.ytd + rest(last), 6);
  });
  it('dès 30 jours relevés : au rythme de l’année, borné entre ½ et 2', () => {
    const last = '2026-01-30';
    expect(projectYear(home(last, 25), last)!.projected).toBeCloseTo(750 + rest(last) * 1.25, 6);
    expect(projectYear(home(last, 50), last)!.projected).toBeCloseTo(1500 + rest(last) * 2, 6);
    expect(projectYear(home(last, 5), last)!.projected).toBeCloseTo(150 + rest(last) / 2, 6);
  });
  it('trente jours RELEVÉS, pas trente jours passés', () => {
    const last = '2026-02-10';
    const holed = home(last, 25).filter((r) => r.day < '2026-01-05' || r.day > '2026-01-20'); // 25 days read
    expect(projectYear(holed, last)!.projected).toBeCloseTo(625 + rest(last), 6);
  });
  it('en juillet, le chiffre d’avant ; les jours perdus comptent comme avant', () => {
    const last = '2026-07-15';
    const recs = home(last, 24);
    const p = projectYear(recs, last)!;
    const before = [2024, 2025].map((y) => recs.filter((r) => r.day.startsWith(`${y}`)));
    const ratio = before.reduce((s, b) => s + b.filter((r) => r.day.slice(5) > '07-15').length / b.filter((r) => r.day.slice(5) <= '07-15').length, 0) / 2;
    expect(p.projected).toBeCloseTo(p.ytd * (1 + ratio), 6); // the formula before #1166
    expect(projectYear(recs, last, undefined, 100)!.projected).toBeCloseTo(p.projected * (1 + 100 / p.ytd), 6);
  });
  it('rien de consommé le 1er janvier : un nombre, jamais NaN', () => {
    expect(projectYear(home('2026-01-01', 0), '2026-01-01', undefined, 0)!.projected).toBeCloseTo(rest('2026-01-01'), 6);
  });
});

describe('le budget dans les premiers jours', () => {
  const at = (records: DayRecord[], last: string) => {
    todo.length = 0;
    h.state = { priceMode: 'manual', prices: { ...NO_PRICES, base: 0.2 }, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all', rooms: null };
    h.ds = { source: 'test', key: null, meta: { rooms: [{ id: 'a', name: 'A', category: 'heating' }], last_day: last } as unknown as Meta, records, tariffs: new Map(), linky: new Map(), weather: null, offers: new Map() };
    const seen = { goals: '', line: '' };
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'money-zone' ? { set outerHTML(v: string) { seen.goals = String(v); } } : id === 'budget-line' ? { set innerHTML(v: string) { seen.line = String(v); } } : null) });
    fillHome();
    fillGoals();
    const card = budgetCard();
    const all = `${seen.line} ${card} ${seen.goals}`;
    expect(all).not.toMatch(/NaN|Infinity|null|undefined/);
    return { alert: todo.some((x) => x.key === 'budget'), card, ...seen };
  };
  beforeEach(() => {
    mem.clear();
    mem.set(LS_BUDGET, '1600'); // 7 300 kWh at 0,20 €: 1 460 € in a usual year
  });
  const alone = (last: string, kwh: number) => days('2026-01-01', last, () => kwh);

  it.each(['2026-01-01', '2026-01-02'])('au %s, un jour froid ne déclenche pas l’alerte', (last) => {
    const r = at(home(last, 50), last);
    expect(r.alert).toBe(false);
    expect(r.card).toContain('de marge');
    expect(r.line).toContain('de marge');
  });
  it.each(['2026-01-01', '2026-01-02', '2026-01-06'])('sans année précédente, au %s : aucune projection, aucune alerte, et la raison', (last) => {
    const r = at(alone(last, 50), last);
    expect(r.alert).toBe(false);
    for (const out of [r.card, r.goals]) {
      expect(out).toContain('Pas encore de fin d’année estimée');
      expect(out).not.toMatch(/Projeté au 31 décembre|fin d'année ≈|Fixez un budget annuel/);
    }
    expect(r.line).toBe(''); // a budget is saved: « Fixer un budget annuel » would deny it
  });
  it('sans année précédente, le 7 janvier : la projection et l’alerte', () => {
    const r = at(alone('2026-01-07', 50), '2026-01-07');
    expect(r.alert).toBe(true);
    expect(r.card.replace(/\s/g, ' ')).toContain('3 650 €');
  });
  it('un premier relevé en octobre : décembre au rythme des jours relevés, pas étalé depuis janvier', () => {
    const recs = days('2026-10-01', '2026-11-30', () => 50); // 61 days, 610 €
    const r = at(recs, '2026-11-30');
    expect(r.card.replace(/\s/g, ' ')).toContain('920 €'); // and 31 days at 10 €, not 610 / 334 × 365 = 667 €
    // three days read are three days, whatever the date
    expect(at(days('2026-10-01', '2026-10-03', () => 50), '2026-10-03').card).toContain('Pas encore de fin d’année estimée');
  });
  it('un relevé isolé en janvier ne remet pas neuf mois à 0 € dans le rythme', () => {
    const recs = [...days('2026-01-05', '2026-01-05', () => 50), ...days('2026-10-01', '2026-11-30', () => 50)]; // 62 days, 620 €
    const r = at(recs, '2026-11-30');
    expect(r.card.replace(/\s/g, ' ')).toContain('930 €'); // and 31 days at 10 €, not 620 / 330 × 31 = 58 € more
    // a week since that reading, but two days read
    expect(at([...days('2026-01-05', '2026-01-05', () => 50), ...days('2026-01-20', '2026-01-20', () => 50)], '2026-01-20').card).toContain('Pas encore de fin d’année estimée');
  });
  it('rien dépensé après dix jours : pas « 0 € » pour l’année', () => {
    for (const recs of [alone('2026-01-10', 0), home('2026-01-10', 0)]) {
      const r = at(recs, '2026-01-10');
      expect(r.alert).toBe(false);
      expect(r.card).toContain('Pas encore de fin d’année estimée');
    }
  });
  it('l’alerte de l’an dernier ne passe pas dans une année sans projection', () => {
    mem.set(LS_BUDGET_ALERT, '2025');
    expect(at(alone('2026-01-02', 50), '2026-01-02').alert).toBe(false);
    expect(mem.has(LS_BUDGET_ALERT)).toBe(false);
  });
  it('l’alerte de décembre ne reste pas allumée en janvier pour un dépassement sous la marge', () => {
    mem.set(LS_BUDGET, '1300');
    expect(at(home('2025-12-20', 20), '2025-12-20').alert).toBe(true); // 1 460 € against 1 300 €
    mem.set(LS_BUDGET, '1420'); // the budget of 2026: 1 460 € is 3 % over, under the 5 % that start an alert
    expect(at(home('2025-12-20', 20), '2025-12-20').alert).toBe(true); // 2025: still on until back under
    expect(at(home('2026-01-02', 20), '2026-01-02').alert).toBe(false);
    expect(mem.has(LS_BUDGET_ALERT)).toBe(false);
  });
  it('la mémoire d’avant la mise à jour (« 1 ») garde l’alerte de l’année en cours, une fois', () => {
    const last = '2026-07-15';
    mem.set(LS_BUDGET_ALERT, '1');
    expect(at(home(last, 22.4), last).alert).toBe(true); // ≈ 1 635 €: above, within the margin
    expect(mem.get(LS_BUDGET_ALERT)).toBe('2026');
    mem.set(LS_BUDGET_ALERT, '1');
    expect(at(home(last, 20), last).alert).toBe(false); // back under: forgotten
    expect(mem.has(LS_BUDGET_ALERT)).toBe(false);
  });
  it('au-dessus en juillet : l’alerte reste jusqu’à repasser sous le budget', () => {
    const last = '2026-07-15';
    expect(at(home(last, 24), last).alert).toBe(true); // ≈ 1 750 €
    expect(at(home(last, 22.4), last).alert).toBe(true); // ≈ 1 635 €: above, within the margin
    expect(at(home(last, 20), last).alert).toBe(false);
    expect(at(home(last, 22.4), last).alert).toBe(false);
  });
});
