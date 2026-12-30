// #1195: « moins que d'habitude » in colder rooms: one neutral sentence, or nothing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_PRICES } from './analysis';

const h = vi.hoisted(() => ({ ds: null as unknown, raw: null as unknown, state: null as unknown }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  rawDataset: () => h.raw,
  rawRooms: () => (h.raw as Dataset).meta.rooms,
  activeRooms: () => (h.ds as Dataset).meta.rooms,
  datasetDoc: () => Object.assign(() => null, { status: () => 'loaded', get: () => null }),
  onDatasetLoaded: () => {},
  onLock: () => {},
  onDatasetChange: () => {},
  rerender: () => {},
  setState: () => {},
}));
vi.mock('./lazy', () => ({ lazyCard: async () => {} }));

vi.stubGlobal('document', { documentElement: {}, getElementById: () => null });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

import { type DayRecord, addDays } from './aggregate';
import { coldMore } from './comfort';
import type { Dataset, Station } from './data';
import { householdView } from './household';
import { sentenceLengths, visibleText } from './plain';
import { colderRoom, colderSentence } from './views/cold-verdict';
import { renderHome } from './views/home';
import { SIMPLE_PAGES } from './views/proche';
import { homeScope } from './views/verdict-scope';

const FIRST = '2024-01-01';
const LAST = '2026-01-31';
const FROM = '2026-01-01';
const NAMES: Record<string, string> = { salon: 'Salon', parents: 'Chambre parents', enfant: 'Chambre enfant', garage: 'Garage' };

interface Home {
  /** °C of each room this month, and in January a year earlier (21 °C when left out; null: not read). */
  now?: Record<string, number | null>;
  before?: Record<string, number | null>;
  kwh?: number;
  stopped?: string[];
  grouped?: boolean;
  station?: Station;
  partial?: Record<string, string[]>;
  threshold?: number;
}

function load({ now = {}, before = {}, kwh = 6, stopped = [], grouped = false, station, partial = {}, threshold = 19 }: Home) {
  const rooms = Object.keys(NAMES).map((id) => ({ id, name: NAMES[id], category: 'heating', module_types: [] }));
  const records: DayRecord[] = [];
  const weather = new Map<string, [number, number, number]>();
  const temps = new Map(rooms.map((r) => [r.id, new Map<string, [number, number | null]>()]));
  for (let day = FIRST; day <= LAST; day = addDays(day, 1)) {
    weather.set(day, [8, 8, 8]);
    for (const { id } of rooms) {
      records.push({ day, room: id, cat: 'heating', kwh: day >= FROM ? kwh : 10 });
      const said = day >= FROM ? now : day >= '2025-01-01' && day <= '2025-01-31' ? before : {};
      const t = said[id] === undefined ? 21 : said[id];
      if (t !== null) temps.get(id)!.set(day, [t, null]);
    }
  }
  const raw = {
    source: 'demo', records, weather, temps, linky: new Map(), offers: new Map(), tariffs: new Map(), estimated: new Set(), devices: null, station: station ?? null, insights: null,
    meta: { home: { id: 'h', name: 'Maison' }, last_day: LAST, partial_means: partial, stopped_rooms: stopped.map((room) => ({ room, from: '2025-12-01', reason: 'poele', label: '' })), years: [], rooms },
  } as unknown as Dataset;
  h.state = { priceMode: 'manual', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all', rooms: null, home: 'month', comfortThreshold: threshold, roomModuleMap: {}, pinnedRoom: null };
  h.raw = raw;
  h.ds = grouped ? householdView(raw) : raw;
  return homeScope((h.ds as Dataset).records, FROM, LAST);
}
const text = (s: string) => visibleText(s).replace(/\s+/g, ' ').replace(/ ([,.])/g, '$1').trim();
const said = (o: Home, plain = false) => text(colderSentence(load(o), FROM, LAST, plain));

/** A station module « Salon »: `now` cold hours a day this month, `before` a year earlier; `mean`: °C of its days this month. */
function salon(now: number, before: number, n = 24, mean = 20): Station {
  const hours: Record<string, { n: number; humid: number; cold: number }> = {};
  const daily: Record<string, (number | null)[]> = {};
  for (let i = 0; i < 31; i++) {
    hours[addDays('2025-01-01', i)] = { n: 24, humid: 0, cold: before };
    hours[addDays(FROM, i)] = { n, humid: 0, cold: now };
    daily[addDays('2025-01-01', i)] = [19, 22, 20, 50, null];
    daily[addDays(FROM, i)] = [18, 22, mean, 50, null];
  }
  return { modules: { m: { name: 'Salon', type: 'NAModule4', indoor: true } }, daily: { m: daily }, hours: { m: hours } } as unknown as Station;
}

afterEach(() => vi.useRealTimers());

describe('#1195 : la phrase du froid', () => {
  it('jours sous le seuil quand la pièce n’a que la sonde du radiateur, avec un lien vers la pièce', () => {
    const sc = load({ now: { salon: 17 } });
    expect(sc.v?.level).toBe('low');
    expect(text(colderSentence(sc, FROM, LAST))).toBe('Plus froid : Salon, 31 jours sous 19 °C (0 l’an dernier).');
    expect(colderSentence(sc, FROM, LAST)).toContain('href="#piece-salon"');
  });
  it('heures sous 19 °C quand la station les compte', () => {
    expect(said({ station: salon(8, 1) })).toBe('Plus froid : Salon, 248 h sous 19 °C (31 h l’an dernier).');
  });
  it('les heures qui ne disent pas plus de froid ne sont pas contredites par les jours', () => {
    // 31 days with a mean just under 19 °C (none a year earlier), but fewer hours under it
    expect(said({ station: salon(8, 9, 24, 18.9) })).toBe('');
    // the hours of the year before are missing: the days answer
    const s = salon(8, 9, 24, 18.9);
    for (const d of Object.keys(s.hours!.m)) if (d < FROM) delete s.hours!.m[d];
    expect(said({ station: s })).toContain('31 jours');
  });
  it('un jour relevé quelques heures n’est pas comparé (station et sonde)', () => {
    expect(said({ station: salon(8, 1, 12) })).toBe('');
    expect(said({ now: { salon: 17 }, partial: { salon: [FROM] } })).toContain('30 jours');
  });
  it('le seuil est celui choisi dans Air et confort', () => {
    expect(said({ now: { salon: 17 }, threshold: 17 })).toBe('');
    expect(said({ now: { salon: 17 }, threshold: 18 })).toContain('sous 18 °C');
  });
  it('rien sans baisse, ni quand la pièce était aussi froide l’an dernier', () => {
    expect(said({ now: { salon: 17 }, kwh: 10 })).toBe('');
    expect(said({ now: { salon: 17 }, kwh: 15 })).toBe('');
    expect(said({ now: { salon: 17 }, before: { salon: 17 } })).toBe('');
  });
  it('rien sans relevé sur les deux périodes', () => {
    expect(said({ now: { salon: 17 }, before: { salon: null } })).toBe('');
    expect(said({ now: { salon: null }, before: { salon: 17 } })).toBe('');
  });
  it('ni une pièce arrêtée exprès, ni un garage', () => {
    expect(said({ now: { salon: 17 }, stopped: ['salon'] })).toBe('');
    expect(said({ now: { garage: 10 } })).toBe('');
  });
  it('ni une pièce laissée hors du verdict', () => {
    const sc = load({ now: { salon: 17 } });
    expect(colderRoom({ ...sc, left: ['Salon (en partie)'] }, FROM, LAST)).toBeNull();
  });
  it('ni une pièce que la sélection ne compte pas', () => {
    load({ now: { salon: 17 } });
    const only = (room: string) => colderRoom(homeScope((h.ds as Dataset).records.filter((r) => r.room === room), FROM, LAST), FROM, LAST)?.id;
    expect(only('salon')).toBe('salon');
    expect(only('parents')).toBeUndefined();
  });
  it('vue foyer : les chambres restent regroupées', () => {
    const cold = { now: { parents: 16, enfant: 16 } };
    expect(said(cold)).toContain('Chambre parents');
    const grouped = colderSentence(load({ ...cold, grouped: true }), FROM, LAST);
    expect(text(grouped)).toContain('Chambres, 31 jours');
    expect(grouped).not.toMatch(/parents|enfant/);
    expect(said({ ...cold, grouped: true, stopped: ['enfant'] })).toBe('');
  });
  it('la pièce la plus changée est citée', () => {
    const sc = load({ now: { salon: 17, parents: 17 } });
    const t = (h.ds as Dataset).temps.get('salon')!;
    for (let i = 0; i < 10; i++) t.set(addDays(FROM, i), [21, null]);
    expect(colderRoom(sc, FROM, LAST)?.id).toBe('parents');
  });
  it('nettement plus : trois jours de plus, et moitié plus ; assez de jours relevés', () => {
    const cold = (now: number, before: number, read = 31) =>
      new Map(Array.from({ length: read }, (_, i): [string, number][] => [[addDays(FROM, i), i < now ? 1 : 0], [addDays('2025-01-01', i), i < before ? 1 : 0]]).flat());
    expect(coldMore(cold(2, 0), FROM, LAST, 1)?.more).toBe(false);
    expect(coldMore(cold(3, 0), FROM, LAST, 1)).toEqual({ now: 3, before: 0, more: true });
    expect(coldMore(cold(13, 10), FROM, LAST, 1)?.more).toBe(false);
    expect(coldMore(cold(15, 10), FROM, LAST, 1)).toEqual({ now: 15, before: 10, more: true });
    expect(coldMore(cold(6, 0, 6), FROM, LAST, 1)).toBeNull();
    // a day read in one year only counts on neither side
    const holed = cold(15, 0);
    for (let i = 0; i < 5; i++) holed.delete(addDays('2025-01-01', i));
    expect(coldMore(holed, FROM, LAST, 1)).toEqual({ now: 10, before: 0, more: true });
  });
});

describe('#1195 : sur l’Accueil et en vue simple', () => {
  const accueil = () => {
    const view = { innerHTML: '' };
    renderHome(view as unknown as HTMLElement, (h.ds as Dataset).records);
    return String(view.innerHTML);
  };
  const simple = () => {
    const view = { innerHTML: '' };
    SIMPLE_PAGES.accueil!.render(view as unknown as HTMLElement, { page: 'accueil' });
    return String(view.innerHTML);
  };
  it('sous le verdict, sur « Mois » seulement', () => {
    vi.useFakeTimers({ now: new Date('2026-02-01T08:00:00Z') });
    load({ now: { salon: 17 } });
    expect(accueil()).toMatch(/id="verdict-title">[\s\S]*id="verdict-cold">[\s\S]*month-strip/);
    load({ now: { salon: 17 }, kwh: 1 });
    (h.state as { home: string }).home = 'season';
    expect(accueil()).toMatch(/verdict-title">[^<]* de moins que/);
    expect(accueil()).not.toContain('verdict-cold');
    load({});
    expect(accueil()).not.toContain('verdict-cold');
  });
  it('en vue simple, « Ma pièce » compte le froid avec le même thermomètre que le verdict', () => {
    vi.useFakeTimers({ now: new Date('2026-02-01T08:00:00Z') });
    // the station under 19 °C all month, the probe of the radiator at 21 °C
    load({ station: salon(8, 1, 24, 18) });
    const view = { innerHTML: '' };
    SIMPLE_PAGES.piece!.render(view as unknown as HTMLElement, { page: 'piece', room: 'salon' });
    expect(text(String(view.innerHTML))).toMatch(/en moyenne 18 °C 31 jours sous 19 °C en moyenne/);
  });
  /** « Ma pièce » and the card of the room on the Accueil, the module read as `daily` says, the probe at 21 °C. */
  const myRoom = (edit: (daily: Record<string, unknown>) => void, silent = '') => {
    vi.useFakeTimers({ now: new Date('2026-02-01T08:00:00Z') });
    const station = salon(8, 1, 24, 18);
    edit(station.daily.m as unknown as Record<string, unknown>);
    load({ station });
    if (silent) {
      const raw = h.raw as Dataset;
      const salonTemps = new Map([...raw.temps.get('salon')!].filter(([d]) => d < silent));
      h.ds = h.raw = { ...raw, records: raw.records.filter((r) => r.room !== 'salon' || r.day < silent), temps: new Map([...raw.temps, ['salon', salonTemps]]) };
    }
    (h.state as { pinnedRoom: string }).pinnedRoom = 'salon';
    const draw = (page: 'piece' | 'accueil') => {
      const view = { innerHTML: '' };
      SIMPLE_PAGES[page]!.render(view as unknown as HTMLElement, { page, room: 'salon' } as never);
      return text(String(view.innerHTML));
    };
    const [page, home] = [draw('piece'), draw('accueil')];
    for (const m of page.matchAll(/(?:C'est la dernière|Mesure prise|Le radiateur)[^.]*\./g)) expect(Math.max(...sentenceLengths(m[0]))).toBeLessThanOrEqual(15);
    return { page, home };
  };
  it('en vue simple, la température du jour et la moyenne du mois viennent du même thermomètre', () => {
    const { page, home } = myRoom(() => undefined);
    for (const out of [page, home]) expect(out).toMatch(/hier 18,0 °C Il fait un peu frais\./);
    expect(page).not.toContain('21');
  });
  it('en vue simple, un module muet tout le mois : la sonde du radiateur partout, et c’est dit', () => {
    const { page, home } = myRoom((daily) => {
      for (const d of Object.keys(daily)) if (d >= FROM) delete daily[d];
    });
    for (const out of [page, home]) expect(out).toMatch(/hier 21,0 °C Il fait bon\. Mesure prise sur le radiateur : le thermomètre de la pièce est muet ce mois-ci\./);
    expect(page).toMatch(/En janvier, en moyenne 21 °C/);
  });
  it('en vue simple, le 1er du mois : un seul jour manquant ne rend pas le thermomètre muet, deux oui (#1190)', () => {
    const first = (missing: string[]) => {
      vi.useFakeTimers({ now: new Date('2026-01-02T08:00:00Z') });
      const station = salon(8, 1, 24, 18);
      const daily = station.daily.m as unknown as Record<string, unknown>;
      for (const d of ['2025-12-30', '2025-12-31']) daily[d] = daily[FROM];
      for (const d of missing) delete daily[d];
      load({ station });
      const raw = h.raw as Dataset;
      h.ds = h.raw = { ...raw, records: raw.records.filter((r) => r.day <= FROM), temps: new Map([...raw.temps].map(([r, t]) => [r, new Map([...t].filter(([d]) => d <= FROM))])), meta: { ...raw.meta, last_day: FROM } } as Dataset;
      (h.state as { pinnedRoom: string }).pinnedRoom = 'salon';
      const view = { innerHTML: '' };
      SIMPLE_PAGES.accueil!.render(view as unknown as HTMLElement, { page: 'accueil' });
      return text(String(view.innerHTML));
    };
    const one = first([FROM]);
    expect(one).toMatch(/le 31 décembre 18,0 °C|avant-hier 18,0 °C/);
    expect(one).not.toContain('muet ce mois-ci');
    expect(first([FROM, '2025-12-31'])).toMatch(/hier 21,0 °C Il fait bon\. Mesure prise sur le radiateur : le thermomètre de la pièce est muet ce mois-ci\./);
  });
  it('en vue simple, un module muet depuis dix jours ne dit rien d’aujourd’hui ; un radiateur muet n’arrête pas le module', () => {
    const old = myRoom((daily) => {
      for (const d of Object.keys(daily)) if (d > '2026-01-20') delete daily[d];
    });
    for (const out of [old.page, old.home]) expect(out).toMatch(/le 20 janvier 18,0 °C C'est la dernière mesure reçue : le thermomètre de cette pièce ne répond plus\./);
    const radiator = myRoom(() => undefined, '2026-01-20');
    for (const out of [radiator.page, radiator.home]) expect(out).toMatch(/hier 18,0 °C Le radiateur ne répond plus\./);
  });
  /** The sentences of the vue Proche on the room left out, once `lost` days of a room are taken away. */
  const lose = (room: string, lost: (day: string) => boolean, o: Home = {}, other = (_day: string) => false) => {
    vi.useFakeTimers({ now: new Date('2026-02-01T08:00:00Z') });
    load(o);
    const raw = h.raw as Dataset;
    const cut = { ...raw, records: raw.records.filter((r) => !(r.room === room && lost(r.day)) && !(r.room === 'parents' && other(r.day))) } as Dataset;
    h.raw = cut;
    h.ds = o.grouped ? householdView(cut) : cut;
  };
  const leftSaid = (...home: Parameters<typeof lose>) => {
    lose(...home);
    const said = [...simple().matchAll(/<p>([^<]*pas comptée[^<]*)<\/p>/g)].map((m) => text(m[1]));
    expect(said.length).toBe(2);
    for (const s of said) expect(Math.max(...sentenceLengths(s))).toBeLessThanOrEqual(15);
    return said[1];
  };
  it('en vue simple, une pièce laissée de côté l’est pour la vraie raison', () => {
    const since = (day: string) => day >= '2026-01-10';
    expect(leftSaid('enfant', since)).toMatch(/^Chambre enfant ne répond plus depuis le 10 janvier/);
    expect(leftSaid('enfant', since, { grouped: true })).toMatch(/^Chambres \(en partie\) ne répond plus depuis le 10 janvier/);
    // silent this month, back since: last year has nothing to do with it
    expect(leftSaid('enfant', (d) => d >= '2026-01-05' && d <= '2026-01-15')).toBe("Chambre enfant n'est pas comptée : cette pièce n'a pas répondu tous les jours.");
    expect(leftSaid('enfant', (d) => d >= '2025-01-05' && d <= '2025-01-15')).toBe("Chambre enfant n'est pas comptée : cette pièce ne répondait pas l'an dernier.");
  });
  it('en vue simple, la raison est celle de la chambre et de l’année qui l’écartent', () => {
    const GAPS = "n'est pas comptée : cette pièce n'a pas répondu tous les jours.";
    const LAST_YEAR = "n'est pas comptée : cette pièce ne répondait pas l'an dernier.";
    const gaps = (d: string) => d >= '2026-01-05' && d <= '2026-01-15';
    const lastYear = (d: string) => d >= '2025-01-05' && d <= '2025-01-15';
    // two days a year earlier leave nobody out: this month does
    expect(leftSaid('enfant', (d) => gaps(d) || d === '2025-01-05' || d === '2025-01-06')).toBe(`Chambre enfant ${GAPS}`);
    // one day in two is no « hors ligne » run, and last year is the cause all the same
    expect(leftSaid('enfant', (d) => d.startsWith('2025-01') && Number(d.slice(8)) % 2 === 0)).toBe(`Chambre enfant ${LAST_YEAR}`);
    // two days offline now are under the share: last year is the cause
    expect(leftSaid('enfant', (d) => lastYear(d) || d >= '2026-01-30')).toBe(`Chambre enfant ${LAST_YEAR}`);
    // « Chambres »: the other bedroom, kept in the figures, is not the reason
    const grouped = { grouped: true };
    expect(leftSaid('enfant', gaps, grouped, (d) => d === '2025-01-05' || d === '2025-01-06')).toBe(`Chambres (en partie) ${GAPS}`);
    expect(leftSaid('enfant', lastYear, grouped, (d) => d >= '2026-01-30')).toBe(`Chambres (en partie) ${LAST_YEAR}`);
    // both bedrooms out: the one that asks for something, since its first day
    expect(leftSaid('enfant', lastYear, grouped, (d) => d >= '2026-01-10')).toMatch(/^Chambres ne répond plus depuis le 10 janvier/);
  });
  it('l’Accueil dit la même raison, dans la phrase et pour le lecteur d’écran (#1190)', () => {
    const say = (...home: Parameters<typeof lose>) => {
      lose(...home);
      const view = { innerHTML: '' };
      renderHome(view as unknown as HTMLElement, (h.ds as Dataset).records);
      const page = String(view.innerHTML);
      return { said: /consommés (hors .*?), en janvier/.exec(text(page))?.[1], label: /aria-label="[^"]*?, (hors [^"]*?) : /.exec(page.slice(page.indexOf('month-strip')))?.[1], page: text(page) };
    };
    const lastYear = (d: string) => d >= '2025-01-05' && d <= '2025-01-15';
    const since = (d: string) => d >= '2026-01-10';
    const both = (home: Parameters<typeof lose>, expected: string) => {
      const x = say(...home);
      expect([x.said, x.label]).toEqual([expected, expected]);
      return x.page;
    };
    both(['enfant', since], 'hors Chambre enfant, hors ligne depuis le 10 janv.');
    both(['enfant', since, { grouped: true }], 'hors Chambres (en partie), hors ligne depuis le 10 janv.');
    both(['enfant', lastYear, { grouped: true }], 'hors Chambres (en partie), hors ligne l’an dernier');
    both(['enfant', (d) => d >= '2026-01-05' && d <= '2026-01-15'], 'hors Chambre enfant, trop de jours sans relevé');
    // left out for last year, silent again for two days: both are said
    const page = both(['enfant', (d) => lastYear(d) || d >= '2026-01-30'], 'hors Chambre enfant, hors ligne l’an dernier');
    expect(page).toContain('Chambre enfant hors ligne depuis le 30 janv.');
  });
  it('en vue simple, en quinze mots au plus', () => {
    vi.useFakeTimers({ now: new Date('2026-02-01T08:00:00Z') });
    load({ now: { salon: 17 } });
    const p = /<p id="verdict-cold">(.*?)<\/p>/.exec(simple())?.[1] ?? '';
    expect(text(p)).toBe("Plus froid que l'an dernier : Salon, 31 jours sous 19 °C, contre 0.");
    expect(Math.max(...sentenceLengths(visibleText(p)))).toBeLessThanOrEqual(15);
    load({});
    expect(simple()).not.toContain('verdict-cold');
  });
});
