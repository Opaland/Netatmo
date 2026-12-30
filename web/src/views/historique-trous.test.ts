// Historique, Rapport and Pièces on a short archive or one with holes: what was not measured is never
// written 0, a period says the days it really covers, a comparison sets the same days side by side.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DayRecord, addDays } from '../aggregate';
import { NO_PRICES } from '../analysis';
import type { Dataset } from '../data';

const h = vi.hoisted(() => ({ ds: null as unknown, state: null as unknown, els: {} as Record<string, { innerHTML: string }>, bars: [] as unknown[], hbars: [] as unknown[] }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  rawDataset: () => h.ds,
  rawRooms: () => (h.ds as Dataset).meta.rooms,
  activeRooms: () => (h.ds as Dataset).meta.rooms,
  datasetDoc: () => ({ get: () => null, status: () => 'loaded' }),
  onDatasetLoaded: () => undefined,
  onLock: () => undefined,
  rerender: () => undefined,
  setState: () => undefined,
}));
vi.mock('../charts', async () => ({
  cssVar: () => '',
  escapeHtml: (s: string) => s,
  fmtKwh: (await import('../glossary')).fmtKwh,
  barChart: (_el: unknown, o: unknown) => h.bars.push(o),
  hbarChart: (_el: unknown, o: unknown) => h.hbars.push(o),
  waterfallChart: () => undefined,
  disposeAll: () => undefined,
}));
vi.mock('../lazy', () => ({ lazyCard: async () => undefined, lazyAction: async () => undefined }));
const element = () => ({ innerHTML: '', id: 'x', parentElement: null, nextElementSibling: null, insertAdjacentHTML: () => undefined, addEventListener: () => undefined });
vi.stubGlobal('HTMLElement', class {});
vi.stubGlobal('document', { documentElement: {}, getElementById: (id: string) => (h.els[id] ??= element()) });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
beforeEach(() => Object.assign(h, { els: {}, bars: [], hbars: [] }));

type Room = { id: string; name: string; cat: 'heating' | 'water_heater'; spans: [string, string][]; kwh: number };
/** A home read over the spans of each room; the weather, one temperature each day of `cold`. */
function home(last: string, rooms: Room[], cold: [string, string, number][] = []) {
  const records: DayRecord[] = [];
  for (const r of rooms) for (const [a, b] of r.spans) for (let day = a; day <= b; day = addDays(day, 1)) records.push({ day, room: r.id, cat: r.cat, kwh: r.kwh });
  const weather = new Map<string, [number, number, number]>();
  for (const [a, b, t] of cold) for (let day = a; day <= b; day = addDays(day, 1)) weather.set(day, [t, t, t]);
  const first = records.reduce((a, r) => (r.day < a ? r.day : a), last);
  const years = [];
  for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) years.push(y);
  h.ds = {
    source: 'data', records, weather: weather.size ? weather : null, temps: new Map(), linky: new Map(), pmax: new Map(), offers: new Map(), tariffs: new Map(),
    estimated: new Set(), devices: null, station: null, trve: [], tempo: { rows: [], days: new Map() },
    meta: { home: { id: 'home-id-1', name: 'Maison Démo' }, first_day: first, last_day: last, years, rooms: rooms.map((r) => ({ id: r.id, name: r.name, category: r.cat, module_types: [] })) },
  };
  h.state = { priceMode: 'manual', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all', rooms: null, split: 'category', gran: 'month', period: '12m', pieces: '12m', comfortThreshold: 17, showTables: false };
  return h.ds as Dataset;
}
const text = (html: unknown) => String(html).replace(/<[^>]+>/g, ' ').replace(/[\s\u00a0\u202f]+/g, ' ');
const page = () => ({ innerHTML: '', isConnected: true, querySelector: () => element() }) as unknown as HTMLElement;
const heater = (spans: [string, string][], kwh = 10): Room => ({ id: 'salon', name: 'Salon', cat: 'heating', spans, kwh });
const tank = (spans: [string, string][]): Room => ({ id: 'ballon', name: 'Ballon', cat: 'water_heater', spans, kwh: 5 });

const { renderOverview } = await import('./overview');
const { renderReport } = await import('./report');
const { renderAnonymised } = await import('./annual-share');
const { renderRooms } = await import('./rooms');

describe('« Consommation en détail » sur une archive courte ou trouée', () => {
  const draw = (over: Record<string, unknown> = {}, keep: (r: DayRecord) => boolean = () => true) => {
    Object.assign(h.state as object, over);
    const view = page();
    renderOverview(view, (h.ds as Dataset).records.filter(keep));
    return { view: text(view.innerHTML), table: text(h.els['main-table'].innerHTML), labels: (h.bars[0] as { labels: string[] }).labels };
  };
  it.each([
    ['12m', 'du 20 août au 8 nov. 2026'],
    ['2026', 'du 20 août au 8 nov. 2026'],
  ])('période %s, relevés depuis le 20 août : la carte dit les jours qu’elle compte, sans mois inventé', (period, said) => {
    home('2026-11-08', [heater([['2026-08-20', '2026-11-08']])]);
    const d = draw({ period });
    expect(d.view).toContain(said);
    expect(d.labels).toEqual(['août 2026', 'sept. 2026', 'oct. 2026', 'nov. 2026']);
    expect(d.table).not.toMatch(/ 0 /);
  });
  it('un mois sans aucun relevé : total « non mesuré », jamais 0', () => {
    home('2026-04-30', [heater([['2026-01-01', '2026-01-31'], ['2026-03-01', '2026-04-30']])]);
    expect(draw({ period: '2026' }).table).toContain('févr. 2026 non mesuré non mesuré');
  });
  it('trente jours sans relevé du chauffe-eau, seul choisi : « non mesuré », pas « 0 kWh »', () => {
    home('2026-04-30', [heater([['2026-01-01', '2026-04-30']]), tank([['2026-01-01', '2026-03-15']])]);
    const d = draw({ period: '30d', cat: 'water_heater' }, (r) => r.cat === 'water_heater');
    expect(d.view).toContain('non mesuré');
    expect(d.view).not.toContain('0 kWh');
  });
  it('un radiateur arrêté exprès, seul choisi, a bien consommé 0', () => {
    const d = home('2026-04-30', [heater([['2026-01-01', '2026-03-15']]), tank([['2026-01-01', '2026-04-30']])]);
    (d.meta as unknown as { stopped_rooms: unknown }).stopped_rooms = [{ room: 'salon', from: '2026-03-16', reason: 'poele', label: '' }];
    expect(draw({ period: '30d', cat: 'heating' }, (r) => r.cat === 'heating').view).toContain('0 kWh');
  });
});

describe('Rapport : le froid de l’année', () => {
  const cold = (year: number) => {
    Object.assign(h.state as object, { reportYear: year });
    const view = page();
    renderReport(view);
    return /Froid de l'année \(degrés-jours\) (.*?) Faits marquants/.exec(text(view.innerHTML))![1];
  };
  it('des jours sans température l’an dernier ne font pas un hiver doux', () => {
    // 8 °C every day of both years: the same cold; no temperature before July 2025
    home('2026-12-31', [heater([['2025-01-01', '2026-12-31']])], [['2025-07-01', '2026-12-31', 8]]);
    expect(cold(2026)).toContain('3 650');
    expect(cold(2026)).toContain('0 % de froid');
    expect(cold(2026)).toContain('sur les 184 jours');
  });
  it('la collecte commencée en juin : le froid écrit est celui de l’année, la comparaison dit ses jours', () => {
    home('2026-12-31', [heater([['2025-06-01', '2026-12-31']])], [['2025-06-01', '2026-12-31', 8]]);
    expect(cold(2026)).toContain('3 650');
    expect(cold(2026)).toContain('sur les 214 jours');
  });
  it('des jours sans température cette année : « au moins »', () => {
    home('2026-12-31', [heater([['2025-01-01', '2026-12-31']])], [['2025-01-01', '2026-06-30', 8], ['2026-08-01', '2026-12-31', 8]]);
    expect(cold(2026)).toContain('au moins 3 340');
    expect(cold(2026)).toContain('0 % de froid');
  });
  it('deux années entières : rien de plus que le chiffre et son évolution', () => {
    home('2026-12-31', [heater([['2025-01-01', '2026-12-31']])], [['2025-01-01', '2026-12-31', 8]]);
    expect(cold(2026)).not.toMatch(/au moins|sur les/);
  });
});

describe('Rapport anonymisé, comparé comme le rapport complet', () => {
  const draw = (year: number) => {
    const view = page();
    renderAnonymised(view, year, () => undefined);
    return text(view.innerHTML);
  };
  it('la première année n’est comparée à rien : ni « mêmes jours de 2024 », ni colonne de zéros', () => {
    home('2025-12-31', [heater([['2025-01-01', '2025-12-31']])]);
    const t = draw(2025);
    expect(t).not.toContain('2024');
    expect(t).not.toContain('Évolution');
    expect(t).toMatch(/Pièce A 3 650 100 %/);
  });
  it('l’an dernier commencé en juin : les mêmes jours des deux années, pas onze mois contre cinq', () => {
    home('2026-11-08', [heater([['2025-06-01', '2026-11-08']])], [['2025-06-01', '2026-11-08', 8]]);
    const t = draw(2026);
    expect(t).toContain('3 120 kWh 0 % vs 2025');
    expect(t).toContain('comparée à 2025 du 1er juin au 8 nov.');
    expect(t).toMatch(/Pièce A 1 610 1 610 0 %/);
    expect(t).toMatch(/base 18 °C\) 3 120 0 % vs 2025/);
  });
  it('un appareil sans relevé l’an dernier est « non mesuré », jamais 0', () => {
    home('2026-12-31', [heater([['2024-01-01', '2026-12-31']]), tank([['2024-01-01', '2024-12-31'], ['2026-01-01', '2026-12-31']])]);
    expect(draw(2026)).toMatch(/Chauffe-eau 1 825 non mesuré —/);
    const t = draw(2025);
    expect(t).toMatch(/Chauffe-eau non mesuré 1 830 —/);
    expect(t).toContain('chauffage seul : chauffe-eau non mesuré');
    expect(t).not.toContain('/ 0 %');
  });
});

describe('Pièces, comparées à l’an dernier', () => {
  it('une pièce sans relevé sur la période est « non mesuré », ni 0 kWh ni 0 % du total', () => {
    home('2026-12-31', [heater([['2024-01-01', '2026-12-31']]), tank([['2024-01-01', '2025-12-31']])]);
    const view = page();
    renderRooms(view, (h.ds as Dataset).records, 'list');
    expect(text(view.innerHTML)).toMatch(/Ballon Chauffe-eau non mesuré — 1 825/);
    expect((h.hbars[0] as { series: { data: (number | null)[] }[] }).series[0].data).toEqual([3650, null]);
  });
});
