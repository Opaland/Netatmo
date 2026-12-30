// #1197: what « Pièces trop chaudes l'été » says when there is little to show: out of summer, a summer
// running, a room never read, a summer without a previous one, the grouped bedrooms (made-up data).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: null as unknown, raw: null as unknown, loaded: null as unknown, last: '2026-11-08', html: (): string => '', free: false, charts: [] as { series: { name: string; data: (number | null)[] }[] }[] }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  state: {},
  activeRooms: () => (h.ds as { meta: { rooms: unknown[] } }).meta.rooms,
  rawDataset: () => h.raw,
  rawLinks: () => new Map([['salon', 'm0'], ['ch1', 'm2']]),
  datasetDoc: () => ({ status: () => 'loaded', get: () => h.loaded }),
}));
vi.mock('../data', () => ({ isPartial: () => false, loadRoom30: () => null, loadStationHourly: () => null }));
vi.mock('../charts', () => ({ lineChart: (_: unknown, o: never) => h.charts.push(o), escapeHtml: (s: string) => s }));
vi.mock('../ui', () => ({
  esc: (s: string) => s,
  lastDay: () => h.last,
  moduleColor: () => '',
  roomColor: () => '',
  nf0: new Intl.NumberFormat('fr-FR'),
  table: (head: string[], rows: (string | number)[][]) => `[${head.join('|')}]${rows.map((r) => `{${r.join('|')}}`).join('')}`,
  tableToggle: (s: string) => s,
}));
vi.stubGlobal('document', { getElementById: (id: string) => (h.html().includes(`id="${id}"`) ? {} : null) });

import { addDays } from '../aggregate';
import { mountSummer } from './summer';

const MODULES = { m0: { name: 'Salon', type: 'NAMain', indoor: true }, m1: { name: 'Extérieur', type: 'NAModule1', indoor: false }, m2: { name: 'Chambre 1', type: 'NAModule4', indoor: true } };
const room = (id: string, name: string) => ({ id, name, category: 'heating', module_types: [] });
const days = (from: string, count: number, t: number) => Array.from({ length: count * 24 }, (_, i): [string, [number, null, null]] => [`${addDays(from, Math.floor(i / 24))}T${String(i % 24).padStart(2, '0')}`, [t, null, null]]);

/** The page as text, for these hours of each module. */
function page(last: string, hourly: Record<string, [string, [number, null, null]][]>, grouped = false): string {
  h.last = last;
  const rooms = [room('salon', 'Salon'), room('ch1', 'Chambre 1'), room('ch2', 'Chambre 2')];
  const base = { station: { modules: h.free ? { ...MODULES, m3: { name: 'Chambre 3', type: 'NAModule4', indoor: true } } : MODULES, daily: {} }, weather: null };
  h.raw = { ...base, meta: { rooms } };
  h.ds = grouped ? { ...base, meta: { rooms: [rooms[0], room('__bedrooms__', 'Chambres')] }, roomMap: new Map([['ch1', '__bedrooms__'], ['ch2', '__bedrooms__']]) } : h.raw;
  h.loaded = { station: new Map(Object.entries(hourly).map(([k, v]) => [k, new Map(v)])), r30: null, partial: false };
  const el = { innerHTML: '', isConnected: true };
  h.html = () => String(el.innerHTML);
  mountSummer(el as never);
  return String(el.innerHTML).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
}

beforeEach(() => void (h.charts.length = 0));

describe('mountSummer', () => {
  it('out of summer without a reading: said, no chart, no table, no « 0 h »', () => {
    const text = page('2026-11-08', {});
    expect(text).toContain('Hors été');
    expect(text).toContain('aucune pièce n’a de relevé heure par heure pour l’été 2026');
    expect(text).not.toMatch(/\[Pièce|0 h au-dessus|n’a dépassé/);
    expect(h.charts).toEqual([]);
  });

  it('a running summer: up to its last day, a hole in the chart for a day not read, the silent rooms named', () => {
    const text = page('2026-06-10', { m0: [...days('2026-06-01', 2, 30), ...days('2026-06-05', 1, 20)] });
    expect(text).not.toContain('Hors été');
    expect(text).toContain('Été en cours : relevés jusqu’au 10 juin 2026');
    expect(text).toContain('3 sur 10 (station)');
    expect(text).toContain('Sans relevé heure par heure cet été, donc ni chaudes ni fraîches : Chambre 1, Chambre 2.');
    expect(h.charts[0].series).toMatchObject([{ name: 'Salon', data: [24, 24, null, null, 0, null, null, null, null, null] }]);
    expect(text).toContain('Pas de comparaison');
  });

  it('rooms read and never too hot: said, without an empty chart', () => {
    const text = page('2026-11-08', { m0: days('2026-07-01', 3, 22), m1: days('2026-07-01', 3, 18) });
    expect(text).toContain('Aucune pièce relevée n’a dépassé');
    expect(text).toContain('+4,0 °C');
    expect(h.charts).toEqual([]);
  });

  it('the household view: one line « Chambres », no bedroom named, the silent one said', () => {
    const text = page('2026-11-08', { m2: days('2026-07-01', 3, 30) }, true);
    expect(text).toContain('Chambres|48 h|24 h');
    expect(text).toContain('Chambres : 1 capteur sans jour assez relevé cet été, non compté.');
    expect(text).not.toMatch(/Chambre [12]/);
  });

  it('the household view: a bedroom hardly read does not shrink the group, and it is said without its name', () => {
    h.free = true;
    const text = page('2026-11-08', { m2: days('2026-06-01', 107, 30), m3: days('2026-07-20', 1, 35) }, true);
    h.free = false;
    expect(text).toContain('Chambres|1 712 h|856 h|35,0 °C, le 20 juillet');
    expect(text).toContain('Chambres : 1 capteur relevé bien moins de jours que les autres, ses heures ne sont pas comptées (24 h trop chaudes).');
    expect(text).not.toMatch(/Chambre [123]/);
  });

  it('the household view: bedrooms never read on the same dates are not « without a reading »', () => {
    h.free = true;
    const text = page('2026-11-08', { m2: days('2026-06-01', 20, 30), m3: days('2026-07-01', 20, 20) }, true);
    h.free = false;
    expect(text).toContain('Jamais relevées ensemble une journée entière, donc non comptées : Chambres.');
    expect(text).not.toMatch(/aucune pièce n’a de relevé|Sans relevé[^.]*Chambres/);
  });

  it('the household view: a line not counted was hot too, the first sentence says it', () => {
    h.free = true;
    const text = page('2026-11-08', { m0: days('2026-07-01', 1, 29), m2: days('2026-06-01', 20, 30), m3: days('2026-07-01', 20, 30) }, true);
    h.free = false;
    expect(text).toContain('Parmi les pièces comptées, la plus longtemps trop chaude : Salon, 16 h au-dessus de 28 °C le jour, 8 h au-dessus de 26 °C la nuit, mais 30,0 °C relevés le 1er juin à 0 h (Chambres), un relevé non compté.');
    expect(text).not.toMatch(/Chambre [123]/);
  });

  it('every room counted, or the others never hot: no reserve', () => {
    const text = page('2026-11-08', { m0: [...days('2026-07-01', 1, 29), ...days('2026-07-05', 1, 35).slice(0, 5)], m2: days('2026-07-01', 1, 22).slice(0, 5) });
    expect(text).toContain('8 h au-dessus de 26 °C la nuit.');
  });

  it('the household view: a bedroom left out was hot longer than any line, said without its name', () => {
    h.free = true;
    const cool = page('2026-11-08', { m2: days('2026-06-01', 107, 22), m3: days('2026-07-01', 50, 30) }, true);
    const less = page('2026-11-08', { m0: days('2026-06-01', 60, 30), m2: days('2026-06-01', 107, 22), m3: days('2026-07-01', 50, 30) }, true);
    const one = page('2026-11-08', { m2: days('2026-06-01', 107, 22), m3: days('2026-07-01', 1, 30) }, true);
    h.free = false;
    expect(cool).toContain('sur les jours comptés, mais une chambre moins relevée a dépassé ces seuils 1 200 h sur ses 50 jours.');
    expect(cool).toContain('ses heures ne sont pas comptées (1 200 h trop chaudes).');
    expect(less).toContain('960 h au-dessus de 28 °C le jour, 480 h au-dessus de 26 °C la nuit.'); // Salon was hot longer
    expect(less).toContain('ses heures ne sont pas comptées (1 200 h trop chaudes).');
    expect(one).toContain('a dépassé ces seuils 24 h sur son seul jour.');
    expect(cool + less + one).not.toMatch(/Chambre [123]/);
  });

  it('no comparison: not « no day read », a day read in part was', () => {
    const text = page('2026-11-08', { m0: [...days('2026-07-01', 3, 22), ...days('2025-07-01', 1, 22).slice(0, 12)] });
    expect(text).toContain('Pas de comparaison : aucun jour assez relevé aux mêmes dates les deux étés.');
  });

  it('the household view: the comparison says how many bedrooms it holds when it leaves one out', () => {
    h.free = true;
    const both = [...days('2026-07-01', 10, 22), ...days('2025-07-01', 10, 22)];
    const text = page('2026-11-08', { m2: both, m3: [...days('2026-07-01', 10, 30), ...days('2025-07-01', 1, 30)] }, true);
    const all = page('2026-11-08', { m2: both, m3: both }, true);
    h.free = false;
    expect(text).toContain('{Chambres (1 chambre sur les 2 comptées)|0 h|0 h|0 h|0 h|10}');
    expect(all).toContain('{Chambres|0 h|0 h|0 h|0 h|10}');
  });

  it('incomplete days only, everywhere: the highest temperature is said all the same', () => {
    const text = page('2026-11-08', { m0: days('2026-07-20', 1, 25).slice(0, 12), m2: days('2026-07-21', 1, 24).slice(0, 12) });
    expect(text).toContain('La plus haute température relevée : 25,0 °C, le 20 juillet à 0 h (Salon).');
    expect(page('2026-11-08', {})).not.toContain('La plus haute');
  });

  it('too hot on an incomplete day only: the first sentence says it', () => {
    const text = page('2026-11-08', { m0: [...days('2026-07-01', 3, 22), ...days('2026-07-20', 1, 35).slice(0, 12)] });
    expect(text).toContain('n’a dépassé 28 °C le jour et 26 °C la nuit sur les jours comptés, mais 35,0 °C relevés le 20 juillet à 0 h (Salon), jour incomplet.');
  });

  it('a room with incomplete days only is not « without a reading »', () => {
    const half = days('2026-07-20', 1, 35).slice(0, 12);
    const alone = page('2026-11-08', { m0: half });
    expect(alone).toContain('Relevé seulement des jours trop incomplets pour être comptés : Salon.');
    expect(alone).not.toContain('aucune pièce n’a de relevé');
    const text = page('2026-11-08', { m0: half, m2: days('2026-07-01', 3, 22) });
    expect(text).toContain('fraîches : Chambre 2.');
    expect(text).toContain('mais 35,0 °C relevés le 20 juillet à 0 h (Salon), jour incomplet.');
  });

  it('the values of the chart: a day read in part is « not counted », not « no reading »', () => {
    const text = page('2026-11-08', { m0: days('2026-07-01', 3, 30), m2: [...days('2026-07-01', 1, 30), ...days('2026-07-02', 1, 30).slice(0, 5)] });
    expect(text).toContain('{2 juillet 2026|24 h|pas compté}{3 juillet 2026|24 h|pas de relevé}');
  });

  it('read the previous summer on other dates: not « without a reading »', () => {
    const text = page('2026-11-08', { m0: [...days('2026-07-01', 3, 30), ...days('2025-08-01', 3, 30)], m2: [...days('2026-07-01', 3, 22), ...days('2025-07-01', 3, 22)] });
    expect(text).toContain('Aucun jour assez relevé aux mêmes dates les deux étés : Salon.');
    expect(text).not.toContain('Sans relevé pendant');
  });
});
