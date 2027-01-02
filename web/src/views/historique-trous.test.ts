// Historique, Rapport and Pièces on a short archive or one with holes: what was not measured is never
// written 0, a period says the days it really covers, a comparison sets the same days side by side.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DayRecord, addDays } from '../aggregate';
import { NO_PRICES } from '../analysis';
import type { Dataset } from '../data';
import { householdView } from '../household';

const h = vi.hoisted(() => ({ ds: null as unknown, state: null as unknown, raw: null as unknown, els: {} as Record<string, { innerHTML: string }>, bars: [] as unknown[], hbars: [] as unknown[] }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  rawDataset: () => h.raw ?? h.ds,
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
beforeEach(() => Object.assign(h, { raw: null, els: {}, bars: [], hbars: [] }));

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
const { absenceCard } = await import('./habits');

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
    const stopped = draw({ period: '30d', cat: 'heating' }, (r) => r.cat === 'heating');
    expect(stopped.view).toContain('0 kWh');
    expect(stopped.table).toMatch(/avr. 2026 0 /);
    expect(stopped.table).not.toContain('non mesuré');
    for (const split of ['category', 'room']) {
      // the column of the heating, or of the room, then the total: both 0 in April, the month after the stop
      const year = draw({ period: '2026', cat: 'heating', split }, (r) => r.cat === 'heating').table;
      expect(year).toMatch(/avr. 2026 0 0 /);
      expect(year).not.toContain('non mesuré');
    }
  });
  it('deux radiateurs arrêtés, un mois où l’autre n’a rien envoyé : ce mois reste « non mesuré »', () => {
    const d = home('2026-04-30', [heater([['2026-01-01', '2026-01-31']]), { ...heater([['2026-01-01', '2026-01-31'], ['2026-03-01', '2026-03-31']]), id: 'bureau', name: 'Bureau' }, tank([['2026-01-01', '2026-04-30']])]);
    (d.meta as unknown as { stopped_rooms: unknown }).stopped_rooms = [
      { room: 'salon', from: '2026-02-01', reason: 'poele', label: '' },
      { room: 'bureau', from: '2026-04-01', reason: 'poele', label: '' },
    ];
    const only = (r: DayRecord) => r.cat === 'heating';
    const usage = draw({ period: '2026', cat: 'heating' }, only).table;
    expect(usage).toContain('févr. 2026 non mesuré non mesuré');
    expect(usage).toMatch(/avr. 2026 0 0 /);
    const rooms = draw({ period: '2026', cat: 'heating', split: 'room' }, only).table;
    expect(rooms).toMatch(/févr. 2026 (0 non mesuré|non mesuré 0) non mesuré/);
    expect(rooms).toMatch(/avr. 2026 0 0 0 /);
  });
  it.each([
    // added after the months looked at, or gone before the year shown (no column): neither was expected in March
    ['ajouté en juin', [['2026-06-01', '2026-06-30']], /mars 2026 (0 non mesuré|non mesuré 0) 0 /],
    ['enlevé l’an dernier', [['2025-01-01', '2025-11-30']], /mars 2026 0 0 /],
  ] as [string, [string, string][], RegExp][])('Salon arrêté exprès, Bureau %s : un vrai 0 au total', (_, spans, byRoom) => {
    const d = home('2026-06-30', [heater([['2025-01-01', '2026-02-28']]), { ...heater(spans), id: 'bureau', name: 'Bureau' }, tank([['2025-01-01', '2026-06-30']])]);
    (d.meta as unknown as { stopped_rooms: unknown }).stopped_rooms = [{ room: 'salon', from: '2026-03-01', reason: 'poele', label: '' }];
    const only = (r: DayRecord) => r.cat === 'heating';
    expect(draw({ period: '2026', cat: 'heating' }, only).table).toMatch(/mars 2026 0 0 /);
    expect(draw({ period: '2026', cat: 'heating', split: 'room' }, only).table).toMatch(byRoom);
  });
  it('Salon arrêté exprès, Bureau muet depuis février : trente jours sans aucun relevé restent « non mesuré »', () => {
    const d = home('2026-04-30', [heater([['2026-01-01', '2026-02-28']]), { ...heater([['2026-01-01', '2026-02-28']]), id: 'bureau', name: 'Bureau' }, tank([['2026-01-01', '2026-04-30']])]);
    (d.meta as unknown as { stopped_rooms: unknown }).stopped_rooms = [{ room: 'salon', from: '2026-03-01', reason: 'poele', label: '' }];
    expect(draw({ period: '30d', cat: 'heating' }, (r) => r.cat === 'heating').view).toContain('non mesuré');
  });
  it('avant le premier radiateur, le chauffage est « non mesuré », pas 0', () => {
    home('2026-04-30', [heater([['2026-03-01', '2026-04-30']]), tank([['2026-01-01', '2026-04-30']])]);
    expect(draw({ period: '2026', cat: 'heating' }, (r) => r.cat === 'heating').table).toContain('janv. 2026 non mesuré non mesuré');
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

describe('Rapport anonymisé et rapport complet, des jours perdus', () => {
  const both = (year: number) => {
    Object.assign(h.state as object, { reportYear: year });
    const [full, anon] = [page(), page()];
    renderReport(full);
    renderAnonymised(anon, year, () => undefined);
    return { full: text(full.innerHTML), anon: text(anon.innerHTML) };
  };
  it.each([
    ['relevés depuis juin 2025, août 2026 perdu', [['2025-06-01', '2026-07-31'], ['2026-09-01', '2026-12-31']], '1 830 1 830 0 %'],
    ['deux années entières, avril 2026 perdu', [['2025-01-01', '2026-03-31'], ['2026-05-01', '2026-12-31']], '3 350 3 350 0 %'],
  ] as [string, [string, string][], string][])('%s : les mêmes chiffres, une seule explication', (_, spans, row) => {
    home('2026-12-31', [heater(spans)]);
    const t = both(2026);
    expect(t.full).toContain(`Salon ${row}`);
    expect(t.anon).toContain(`Pièce A ${row}`);
    expect(t.anon.match(/Tableau/g)).toHaveLength(1);
    expect(t.anon).toMatch(/Tableau et évolution.* : comparaison sur les \d+ jours relevés les deux années\. Le total de l’année, en tête, compte tous les jours\./);
    expect(t.anon).not.toContain('tous ceux mesurés');
  });
  it('#1241 : une première année sans relevé du chauffe-eau : « non mesuré » dans son tableau, pas 0', () => {
    home('2026-12-31', [heater([['2025-01-01', '2025-12-31']]), tank([['2026-01-01', '2026-01-31']])]);
    expect(both(2025).anon).toMatch(/Chauffe-eau non mesuré/);
  });
  it('un radiateur arrêté exprès toute l’année a consommé 0, il n’est pas « non mesuré »', () => {
    const d = home('2026-12-31', [heater([['2025-01-01', '2025-12-31']]), tank([['2025-01-01', '2026-12-31']])]);
    (d.meta as unknown as { stopped_rooms: unknown }).stopped_rooms = [{ room: 'salon', from: '2026-01-01', reason: 'poele', label: '' }];
    const t = both(2026);
    expect(t.full).toMatch(/Salon 0 3 650 −100 %/);
    expect(t.anon).toMatch(/Pièce A 0 3 650 −100 %/);
  });
  it.each([
    ['avril 2026 perdu', [['2025-01-01', '2026-03-31'], ['2026-05-01', '2026-12-31']], '7 000', '3 350'],
    ['aucun jour perdu', [['2025-01-01', '2026-12-31']], '7 300', '3 650'],
  ] as [string, [string, string][], string, string][])('vue foyer, une chambre ajoutée cette année, %s : colonnes et évolution d’accord, et la chambre laissée de côté est dite', (_, spans, all, kept) => {
    const raw = home('2026-12-31', [
      { ...heater(spans), id: 'ch1', name: 'Chambre Alba' },
      { ...heater([['2026-01-01', '2026-12-31']]), id: 'ch2', name: 'Chambre Brume' },
      tank([['2025-01-01', '2026-12-31']]),
    ]);
    h.raw = raw;
    h.ds = householdView(raw);
    const t = both(2026);
    expect(t.full).toContain(`${all} kWh`); // the heating at the top, both bedrooms
    expect(t.full).toContain(`Chambres (en partie) ${kept} ${kept} 0 %`);
    expect(t.anon).toMatch(new RegExp(`Pièce A \\(en partie\\) ${kept} ${kept} 0 %`));
    for (const page of [t.full, t.anon]) {
      expect(page).toContain('« en partie » : les kWh et l’évolution de cette ligne laissent de côté');
      expect(page).not.toMatch(/Alba|Brume/);
    }
    expect(t.anon).not.toContain('Chambre');
  });
  it('trop peu de jours pour comparer : la ligne garde toutes les chambres, sans « en partie »', () => {
    const raw = home('2026-12-31', [
      { ...heater([['2025-01-01', '2025-01-20'], ['2026-01-19', '2026-12-31']]), id: 'ch1', name: 'Chambre Alba' },
      { ...heater([['2026-01-01', '2026-12-31']]), id: 'ch2', name: 'Chambre Brume' },
    ]);
    h.raw = raw;
    h.ds = householdView(raw);
    const t = both(2026);
    expect(t.full).toMatch(/Chambres [\d ]+ —/);
    expect(t.anon).not.toContain('(en partie)');
  });
});

describe('Absences : les totaux de la carte', () => {
  it('une absence ajoutée par-dessus une détectée ne compte pas ses jours deux fois, ni en euros ni en kWh', () => {
    const d = home('2026-03-31', [heater([['2025-10-01', '2026-03-31']]), tank([['2025-10-01', '2026-03-31']])]);
    const away = (day: string) => day >= '2026-01-10' && day <= '2026-01-19';
    const t = (day: string) => Number(day.slice(8)) % 10;
    d.weather = new Map(d.records.map((r) => [r.day, [t(r.day), t(r.day), t(r.day)]]));
    for (const r of d.records) if (r.cat === 'heating') r.kwh = away(r.day) ? 0 : 2 * (18 - t(r.day));
    Object.assign(h.state as object, { prices: { ...NO_PRICES, base: 0.2 } });
    const total = (list: [string, string, boolean][]) => {
      const card = text(absenceCard(list.map(([from, to, manual]) => ({ from, to, manual })), { dismissed: [], added: [] }));
      return /Chauffage économisé .*?Coupé/.exec(card)![0];
    };
    const alone = total([['2026-01-10', '2026-01-19', false]]);
    expect(alone).toContain('50 kWh, 10 €');
    expect(total([['2026-01-12', '2026-01-15', true], ['2026-01-10', '2026-01-19', false]])).toBe(alone);
    // half over it: the ten days, once each
    expect(total([['2026-01-14', '2026-01-19', false], ['2026-01-10', '2026-01-16', true]])).toBe(alone);
  });
  /** The water heater left on all along, under a contract at 0.20 €/kWh then, from 15 January 2026, one at 0.40 €. */
  const priced = (last: string, end: string | null) => {
    const d = home(last, [heater([['2025-10-01', last]]), tank([['2025-10-01', last]])]);
    const row = (kva: number, price: number) => ({ from: '2024-01-01', to: end, kva, fixedYear: 100, hc: price, hp: price });
    d.offers = new Map([['edf-trv-hphc', [row(6, 0.2), row(9, 0.4)]]]);
    Object.assign(h.state as object, {
      priceMode: 'trve',
      contracts: [{ from: '2024-01-01', offer: 'edf-trv-hphc', kva: 6 }, { from: '2026-01-15', offer: 'edf-trv-hphc', kva: 9 }],
    });
  };
  const water = (list: [string, string][]) => {
    const card = text(absenceCard(list.map(([from, to]) => ({ from, to, manual: true })), { dismissed: [], added: [] }));
    return { total: /resté en marche : (.*?) sur les absences listées/.exec(card)![1], rows: [...card.matchAll(/· chauffe-eau resté en marche : (.*?) Retirer/g)].map((m) => m[1].trim()) };
  };
  it('à cheval sur un changement de contrat, deux périodes se recouvrant : chaque jour à son prix, une fois', () => {
    priced('2026-03-31', null);
    // 5 kWh a day: five days at 1 €, five at 2 €
    expect(water([['2026-01-10', '2026-01-19']])).toEqual({ total: '50 kWh, 15 €', rows: ['50 kWh, 15 €'] });
    expect(water([['2026-01-14', '2026-01-19'], ['2026-01-10', '2026-01-16']])).toEqual({ total: '50 kWh, 15 €', rows: ['30 kWh, 11 €', '35 kWh, 9 €'] });
  });
  it('un jour consommé sans prix : les kWh, pas une partie des euros', () => {
    priced('2027-03-31', '2026-01-17'); // no price list since, nor any average price over the last twelve months
    expect(water([['2026-01-10', '2026-01-19']])).toEqual({ total: '50 kWh', rows: ['50 kWh'] });
    expect(water([['2026-01-18', '2026-01-19'], ['2026-01-10', '2026-01-17']])).toEqual({ total: '50 kWh', rows: ['10 kWh', '40 kWh, 11 €'] });
  });
});

describe('Pièces, comparées à l’an dernier', () => {
  const bars = () => (h.hbars[0] as { series: { data: (number | null)[] }[] }).series.map((s) => s.data);
  it('un radiateur arrêté exprès a consommé 0 ; une pièce sans relevé l’an dernier n’a pas de barre à 0', () => {
    const d = home('2026-12-31', [heater([['2025-01-01', '2025-12-31']]), tank([['2026-01-01', '2026-12-31']])]);
    (d.meta as unknown as { stopped_rooms: unknown }).stopped_rooms = [{ room: 'salon', from: '2026-01-01', reason: 'poele', label: '' }];
    const view = page();
    renderRooms(view, d.records, 'list');
    expect(text(view.innerHTML)).toMatch(/Salon Chauffage 0 0 %/);
    expect(bars()).toEqual([[1825, 0], [null, 3650]]);
  });
  it('une pièce sans relevé sur la période est « non mesuré », ni 0 kWh ni 0 % du total', () => {
    home('2026-12-31', [heater([['2024-01-01', '2026-12-31']]), tank([['2024-01-01', '2025-12-31']])]);
    const view = page();
    renderRooms(view, (h.ds as Dataset).records, 'list');
    expect(text(view.innerHTML)).toMatch(/Ballon Chauffe-eau non mesuré — 1 825/);
    expect((h.hbars[0] as { series: { data: (number | null)[] }[] }).series[0].data).toEqual([3650, null]);
  });
});
