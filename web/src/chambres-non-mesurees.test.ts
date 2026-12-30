// #1182: a bedroom without readings on one side of a comparison leaves it alone, whether the bedrooms are shown one
// by one or grouped (« Chambres »): every screen that asks unmeasuredReasons gives the same change in both views.
import { describe, expect, it, vi } from 'vitest';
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

// the colours of the rooms are read from the page
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

import { type DayRecord, addDays, minusYears, pctChange, total } from './aggregate';
import type { Dataset } from './data';
import { householdView } from './household';
import { heatingSeries, measureAct, signatureChange } from './mes-gestes';
import { type QuestionId, answer } from './questions';
import { comparedYears, leftReasons, offlineInfo, offlineLine, roomNameShown, stoppedIds } from './views/offline-rooms';
import { askedRoomName } from './views/questions';
import { splitHtml, splitOf } from './views/journee';
import { renderExplain } from './views/explain';
import { homeScope } from './views/verdict-scope';
import { summaryOf, weekHtml } from './views/week';

const FIRST = '2024-01-01';
const LAST = '2026-01-31';
const JAN = ['2026-01-01', LAST] as const;
const NAMES: Record<string, string> = { salon: 'Salon', parents: 'Chambre parents', enfant: 'Chambre enfant' };
type Span = [string, string];

/** Every room 10 kWh a day over its spans; 8 °C outdoors every day. */
function load(spans: Record<string, Span[]>, stopped: { room: string; from: string }[], grouped: boolean, tweak: (raw: Dataset) => void = () => {}) {
  const records: DayRecord[] = [];
  const weather = new Map<string, [number, number, number]>();
  for (let day = FIRST; day <= LAST; day = addDays(day, 1)) {
    weather.set(day, [8, 8, 8]);
    for (const [room, on] of Object.entries(spans)) if (on.some(([a, b]) => day >= a && day <= b)) records.push({ day, room, cat: 'heating', kwh: 10 });
  }
  const rooms = Object.keys(spans).map((id) => ({ id, name: NAMES[id], category: 'heating', module_types: [] }));
  const raw = {
    source: 'demo', records, weather, temps: new Map(), linky: new Map(), offers: new Map(), tariffs: new Map(), estimated: new Set(), devices: null, station: null, insights: null,
    meta: { home: { id: 'h', name: 'Maison' }, last_day: LAST, stopped_rooms: stopped.map((s) => ({ ...s, reason: 'poele', label: '' })), years: [], rooms },
  } as unknown as Dataset;
  tweak(raw);
  h.state = { priceMode: 'manual', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all' };
  h.raw = raw;
  h.ds = grouped ? householdView(raw) : raw;
  return h.ds as Dataset;
}

const text = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

/** The same home in both views; what `read` says of each. */
const inBoth = <T>(spans: Record<string, Span[]>, stopped: { room: string; from: string }[], read: (d: Dataset) => T, tweak?: (raw: Dataset) => void): [T, T] => [read(load(spans, stopped, false, tweak)), read(load(spans, stopped, true, tweak))];

const all: Span = [FIRST, LAST];
/** The child's radiator is read since June 2025 only: counted, it made « +50 % » of a home that changed nothing. */
const ADDED = { salon: [all], parents: [all], enfant: [['2025-06-01', LAST] as Span] };
/** « Chambres » does not follow the bedrooms one by one: the one left out keeps the name of the group. */
const PART = 'Chambres (en partie)';
const named = <T>(x: T): T => JSON.parse(JSON.stringify(x).replaceAll('Chambre enfant', PART)) as T;
const PHRASE = 'hors Chambre enfant (ajouté le 1er juin 2025)';
/** The parents' radiator switched off on purpose since: a real fall, which does not keep the child's. */
const ONE_OFF = { ...ADDED, parents: [[FIRST, '2025-12-31'] as Span] };
const STOP = [{ room: 'parents', from: '2026-01-01' }];

describe('une chambre non mesurée d’un côté : la même comparaison par pièce et en vue « Chambres » (#1182)', () => {
  it('verdict de l’Accueil', () => {
    const read = (d: Dataset) => {
      const s = homeScope(d.records, ...JAN);
      return { pct: s.v!.pct, spent: s.spent.kwh, unmeasured: s.unmeasured };
    };
    const [rooms, grouped] = inBoth(ADDED, [], read);
    expect(rooms).toEqual({ pct: 0, spent: 620, unmeasured: { names: ['Chambre enfant'], phrase: PHRASE } });
    expect(grouped).toEqual(named(rooms));
    const [off, offGrouped] = inBoth(ONE_OFF, STOP, read);
    expect(off).toMatchObject({ pct: -50, unmeasured: { phrase: PHRASE } });
    expect(offGrouped).toEqual(named(off));
  });

  it('deux périodes comparées (rapport, Année par année, hivers, Pièces)', () => {
    const read = (d: Dataset) => {
      const c = comparedYears(d.records, ...JAN);
      return { pct: pctChange(total(c.records, ...JAN), total(c.records, minusYears(JAN[0]), minusYears(JAN[1]))), phrase: c.phrase, names: c.names, ids: [...c.ids] };
    };
    const [rooms, grouped] = inBoth(ADDED, [], read);
    expect(rooms).toEqual({ pct: 0, phrase: PHRASE, names: ['Chambre enfant'], ids: ['enfant'] });
    // the row « Chambres » is still compared, on the other bedroom
    expect(grouped).toEqual({ ...named(rooms), ids: [] });
    const [off, offGrouped] = inBoth(ONE_OFF, STOP, read);
    expect(off).toMatchObject({ pct: -50, phrase: PHRASE });
    expect(offGrouped.pct).toBe(-50);
    expect(offGrouped.phrase).toBe(named(PHRASE));
  });

  it('toutes les chambres sans relevé l’an dernier : « Chambres » sort en entier', () => {
    const c = inBoth({ salon: [all], enfant: ADDED.enfant }, [], (d) => comparedYears(d.records, ...JAN));
    expect(c.map((x) => [...x.ids])).toEqual([['enfant'], ['__bedrooms__']]);
    expect(c[1].phrase).toBe('hors Chambres (ajouté le 1er juin 2025)');
  });

  it('tout le groupe écarté : « Chambres », une seule fois, sur chaque écran (#1190)', () => {
    const TEXT = 'hors Chambres (ajouté le 1er juin 2025)';
    const spans = { salon: [all], parents: ADDED.enfant, enfant: ADDED.enfant };
    const d = load(spans, [], true);
    expect(homeScope(d.records, ...JAN).unmeasured).toEqual({ names: ['Chambres'], phrase: TEXT });
    expect(comparedYears(d.records, ...JAN)).toMatchObject({ names: ['Chambres'], phrase: TEXT });
    expect(text(weekHtml(summaryOf(d.records), '', roomNameShown()))).toContain(`Comparaison ${TEXT}.`);
    const input = { records: d.records, weather: d.weather, lastDay: LAST, cost: null, roomName: askedRoomName(), stopped: stoppedIds(), lost: offlineInfo().lost };
    for (const q of ['normal', 'why', 'room'] as QuestionId[]) expect(answer(q, '2026-01', input).lines).toContain('Hors Chambres (ajouté le 1er juin 2025).');
    // silent for long, not added since
    const gone: Span[] = [[FIRST, '2026-01-10']];
    const s = load({ salon: [all], parents: gone, enfant: gone }, [], true);
    expect(answer('why', '2026-01', { ...input, records: s.records, roomName: askedRoomName(), lost: offlineInfo().lost }).lines[0]).toMatch(/^Hors Chambres\s: trop de jours sans relevé\.$/);
    // one added since, the other silent: two reasons, still no bedroom kept
    const m = load({ salon: [all], parents: ADDED.enfant, enfant: gone }, [], true);
    const mixed = { ...input, records: m.records, roomName: askedRoomName(), stopped: stoppedIds(), lost: offlineInfo().lost };
    for (const q of ['normal', 'why', 'room'] as QuestionId[]) expect(answer(q, '2026-01', mixed).lines.join(' '), q).toMatch(/Hors Chambres \(ajouté le 1er juin 2025\)\. Hors Chambres\s: trop de jours sans relevé\./);
  });

  it('« Cette semaine »', () => {
    const read = (d: Dataset) => {
      const w = summaryOf(d.records);
      return { climate: w.climate, noClimate: w.noClimate, leftOut: [...w.leftOut] };
    };
    const [rooms, grouped] = inBoth(ADDED, [], read);
    expect(rooms).toEqual({ climate: 0, noClimate: null, leftOut: [['enfant', '2025-06-01']] });
    expect(grouped).toEqual(named(rooms));
    expect(roomNameShown()('enfant')).toBe(PART);
    // the days the room left out lost do not take the week away, grouped or not
    const holed = { ...ADDED, enfant: [['2025-06-01', '2026-01-27'], ['2026-01-29', LAST]] as Span[] };
    const [h1, h2] = inBoth(holed, [], read);
    expect(h1).toEqual(rooms);
    expect(h2).toEqual(rooms);
  });

  it.each(['normal', 'why'] as QuestionId[])('question « %s »', (q) => {
    const read = (d: Dataset) =>
      answer(q, '2026-01', { records: d.records, weather: d.weather, lastDay: LAST, cost: null, roomName: askedRoomName(), stopped: stoppedIds(), lost: offlineInfo().lost }).lines.slice(0, 2);
    const [rooms, grouped] = inBoth(ADDED, [], read);
    expect(rooms[0]).toBe('Hors Chambre enfant (ajouté le 1er juin 2025).');
    expect(rooms[1]).toMatch(/0\s%/);
    expect(rooms[1]).not.toMatch(/50\s%/);
    expect(grouped).toEqual(named(rooms));
    const [off, offGrouped] = inBoth(ONE_OFF, STOP, read);
    expect(off[1]).toMatch(/−50\s%/);
    expect(offGrouped).toEqual(named(off));
  });

  it('question « why » : une chambre arrêtée exprès n’est pas nommée non plus', () => {
    const read = (d: Dataset) =>
      answer('why', '2026-01', { records: d.records, weather: d.weather, lastDay: LAST, cost: null, roomName: askedRoomName(), stopped: stoppedIds(), stops: [{ room: 'parents', from: '2026-01-02', to: LAST }], lost: offlineInfo().lost }).lines.join(' ');
    const [rooms, grouped] = inBoth({ salon: [all], parents: [[FIRST, '2026-01-01']], enfant: [all] }, [{ room: 'parents', from: '2026-01-02' }], read);
    expect(rooms).toContain('Chambre parents');
    expect(grouped).toContain('Chambres (en partie)');
    expect(grouped).not.toContain('Chambre parents');
  });

  it('question « quelle pièce » : les chambres comparées sans celle qui n’était pas relevée', () => {
    const read = (d: Dataset) => answer('room', '2026-01', { records: d.records, weather: d.weather, lastDay: LAST, cost: null, roomName: askedRoomName(), stopped: stoppedIds(), lost: offlineInfo().lost }).lines;
    const [rooms, grouped] = inBoth(ADDED, [], read);
    expect(rooms[0]).toMatch(/^Aucune pièce n’a augmenté/);
    expect(rooms[2]).toBe('Hors Chambre enfant (ajouté le 1er juin 2025).');
    expect(grouped).toEqual(named(rooms).map((l) => l.replace('Chambre parents', 'Chambres (regroupées)')));
  });

  it('« Mes gestes »', () => {
    const DAY = '2026-01-04';
    const read = (d: Dataset) => {
      const o = measureAct(DAY, FIRST, LAST, heatingSeries(d.records, d.weather!, new Set(), stoppedIds(), () => 1), signatureChange);
      return o.state === 'mesure' ? { pct: o.pct, leftOut: [...o.leftOut] } : o;
    };
    // the radiator added on the day of the act
    const [rooms, grouped] = inBoth({ ...ADDED, enfant: [[DAY, LAST]] }, [], read);
    expect(rooms).toEqual({ pct: 0, leftOut: [['enfant', DAY]] });
    expect(grouped).toEqual(named(rooms));
    const [off, offGrouped] = inBoth({ ...ADDED, parents: [[FIRST, '2026-01-03']], enfant: [[DAY, LAST]] }, [{ room: 'parents', from: DAY }], read);
    expect(off).toMatchObject({ pct: -50 });
    expect(offGrouped).toEqual(named(off));
  });

  it('« Expliquer un mois »', () => {
    const page = () => {
      const view = { innerHTML: '' };
      renderExplain(view as unknown as HTMLElement, '2026-01');
      return String(view.innerHTML);
    };
    const read = () => text(/id="explain-sentence">(.*?)<\/p>/s.exec(page())![1]);
    const [rooms, grouped] = inBoth(ADDED, [], read);
    expect(rooms).toMatch(/à peu près autant qu’en janvier 2025 \(0 %\)/);
    expect(grouped).toBe(named(rooms));
    // #1190: without the meter, the bedroom left out is named with what is counted
    const [c1, c2] = inBoth(ADDED, [], () => text(/class="scope"[^>]*>(.*?)<\/p>/s.exec(page())![1]));
    expect(c1).toContain(`radiateurs et chauffe-eau (sans compteur Linky), ${PHRASE}, du 1er janv.`);
    expect(c2).toBe(named(c1));
    // with the meter, the bedroom is counted in the other usages, and named there
    const metered = (d: Dataset) => {
      for (const day of d.weather!.keys()) d.linky.set(day, 50);
      return text(page());
    };
    const [m1, m2] = inBoth(ADDED, [], metered);
    expect(m1).toContain('dont Chambre enfant (ajouté le 1er juin 2025)');
    expect(m2).toContain(`dont ${PART} (ajouté le 1er juin 2025)`);
    expect(m2).not.toContain('Chambre enfant');
    expect(m1).not.toContain('hors Chambre enfant'); // counted there, not left out
    // the other bedroom out of reach a few days does not bring the one added back
    const [h1, h2] = inBoth({ ...ADDED, parents: [[FIRST, '2026-01-09'], ['2026-01-15', LAST]] }, [], () => /\((−\d+ %)/.exec(read())![1]);
    expect(h1).toBe('−8 %');
    expect(h2).toBe(h1);
  });

  describe('« Expliquer un mois » explique sur les pièces et regroupe à l’affichage (#1183)', () => {
    const FULL = { salon: [all], parents: [all], enfant: [all] };
    /** The parts of the change (kWh), the rows of the rooms and the whole page. */
    const read = () => {
      const view = { innerHTML: '' };
      renderExplain(view as unknown as HTMLElement, '2026-01');
      const page = String(view.innerHTML);
      const values = [...page.matchAll(/class="cascade-label">(.*?)<.*?class="cascade-value">(.*?)</gs)].map((m) => `${m[1]} ${text(m[2])}`);
      const rooms = text(/id="explain-rooms"(.*?)<\/section>/s.exec(page)![1]);
      return { values, rooms, sentence: text(/id="explain-sentence">(.*?)<\/p>/s.exec(page)![1]), page: text(page), html: page };
    };
    /** `kwh` a day in January 2026 for each room (10 before), the setpoints, 60 kWh a day at the meter. */
    const january = (kwh: Record<string, number>, o: { meter?: boolean; asked?: Record<string, number> } = {}) => (raw: Dataset) => {
      for (const r of raw.records) if (r.day >= JAN[0]) r.kwh = kwh[r.room] ?? r.kwh;
      if (o.meter) for (const day of raw.weather!.keys()) raw.linky.set(day, 60);
      for (const [room, sp] of Object.entries(o.asked ?? {})) raw.temps.set(room, new Map([...raw.weather!.keys()].map((day) => [day, [19, day >= JAN[0] ? sp : 19]])));
    };
    const same = (spans: Record<string, Span[]>, stopped: { room: string; from: string }[], tweak?: (raw: Dataset) => void) => {
      const [rooms, grouped] = inBoth(spans, stopped, read, tweak);
      expect(rooms.values.length).toBeGreaterThan(2);
      expect(grouped.values).toEqual(rooms.values);
      // neither the name of a bedroom nor its id (the links)
      expect(grouped.html).not.toMatch(/Chambre (parents|enfant)|piece-(parents|enfant)/);
      return [rooms, grouped];
    };

    it('une chambre arrêtée ne prend pas la hausse de l’autre', () => {
      const [rooms, grouped] = same({ ...FULL, parents: [[FIRST, '2025-12-31']] }, STOP, january({ enfant: 15 }));
      expect(rooms.values).toEqual(expect.arrayContaining(['Poêle −310 kWh', 'Pièces +155 kWh']));
      expect(rooms.sentence).toContain('le poêle (Chambre parents) (−310 kWh)');
      expect(grouped.sentence).toBe(rooms.sentence.replace('Chambre parents', PART).replace('Chambre enfant', PART));
      expect(grouped.rooms).toMatch(/Chambres \(en partie\).*−310 kWh.*Chambres \(en partie\).*465 kWh contre 310 kWh.*\+155 kWh/);
      expect(grouped.page).toContain('Chambres (en partie) : radiateur arrêté depuis le 1er janv. 2026');
    });

    it('une chambre hors ligne ne prend pas la hausse de l’autre, avec ou sans compteur', () => {
      for (const meter of [false, true]) {
        const [rooms, grouped] = same({ ...FULL, parents: [[FIRST, '2026-01-09'], ['2026-01-20', LAST]] }, [], january({ enfant: 15 }, { meter }));
        expect(rooms.values).toContain('Pièces +155 kWh');
        expect(grouped.page).toContain('Chambres (en partie) : hors ligne du 10 janv. au 19 janv. 2026');
        expect(grouped.sentence).toBe(rooms.sentence.replace('Chambre parents', PART).replace('Chambre enfant', PART));
      }
    });

    it('hors ligne l’an dernier seulement : mesurée ce mois-ci, le trou est dit un an plus tôt', () => {
      const spans = { ...FULL, parents: [[FIRST, '2025-01-09'], ['2025-01-20', LAST]] as Span[] };
      for (const meter of [true, false]) {
        const [rooms, grouped] = same(spans, [], january({}, { meter }));
        for (const x of [rooms, grouped]) {
          expect(x.page).toContain('hors ligne du 10 janv. au 19 janv. 2025');
          expect(x.page).not.toMatch(/plus mesurée|aucun compteur Linky|Ce mois-ci, le compteur|pas une économie/);
          expect(x.page).toContain(meter ? 'Le compteur en voyait ≈ 100 kWh' : 'n’a pas pu être estimée');
          expect(x.rooms).toContain(`janv. 2025 · 310 kWh contre ${meter ? '≈ 310' : '210'} kWh`);
          expect(x.page).toContain(meter ? 'estimée d’après le compteur Linky' : 'non mesurée un an plus tôt, sans compteur Linky');
        }
      }
    });

    it('la température demandée se compte chambre par chambre', () => {
      // one bedroom heats three times the other: the mean of the group would weigh them alike
      const [rooms] = same(FULL, [], (raw) => {
        for (const r of raw.records) if (r.room === 'parents') r.kwh = 30;
        january({}, { asked: { salon: 19, parents: 21, enfant: 19 } })(raw);
      });
      expect(rooms.values).toContain('Consignes +130 kWh');
    });

    it('toutes les chambres dans le même cas : une seule ligne, « Chambres »', () => {
      const both = [[FIRST, '2025-12-31'] as Span];
      const [, off] = same({ salon: [all], parents: both, enfant: both }, [STOP[0], { ...STOP[0], room: 'enfant' }]);
      expect(off.sentence).toContain('le poêle (Chambres) (−620 kWh)');
      expect(off.page.match(/Chambres : radiateur arrêté/g)).toHaveLength(1);
      const [, plain] = same(FULL, [], january({ parents: 12, enfant: 13 }));
      expect(plain.rooms).toMatch(/Chambres\s*775 kWh contre 620 kWh.*\+155 kWh/);
      expect(plain.html).not.toContain('en partie');
    });

    it('deux chambres arrêtées à des jours différents : nommées une fois dans la phrase', () => {
      const [, grouped] = same({ salon: [all], parents: [[FIRST, '2025-12-31']], enfant: [[FIRST, '2025-11-30']] }, [STOP[0], { room: 'enfant', from: '2025-12-01' }]);
      expect(grouped.sentence).toContain('le poêle (Chambres (en partie)) (−620 kWh)');
      expect(grouped.page).toContain('arrêté depuis le 1er déc. 2025');
      expect(grouped.page).toContain('arrêté depuis le 1er janv. 2026');
    });
  });

  it('une chambre coupée au tableau est reconnue', () => {
    const d = load({ ...ADDED, enfant: [[FIRST, '2026-01-10']] }, [], true);
    Object.assign((h.raw as Dataset).meta, { electric_panel: { boards: [{ name: 'T', rows: [{ rcd: '', breakers: [{ label: 'x', amps: 16, use: 'radiateur', room: 'enfant', off: true }] }] }] } });
    expect(homeScope(d.records, ...JAN).left).toEqual([PART]);
    expect([...leftReasons(...JAN)]).toEqual([[PART, { why: 'cut', since: null }]]);
  });
});

describe('« Ma journée » : une pièce arrêtée exprès (#1203)', () => {
  const NOTE = 'arrêté depuis le 10 janv. 2026 (poêle)';
  // silent from the 5th on, declared stopped on the 10th
  const home = () => load({ salon: [all], enfant: [[FIRST, '2026-01-04']] }, [{ room: 'enfant', from: '2026-01-10' }], false);
  const line = (day: string) => /Chambre enfant <small[^>]*>(.*?)<\/small>/.exec(splitHtml(splitOf(day), null, false))?.[1];

  it('dit l’arrêt et son motif, comme Pièces, et garde « aucun relevé » avant', () => {
    home();
    expect(offlineLine('enfant', '2026-01-20', '2026-01-20')).toContain(NOTE);
    expect(line('2026-01-20')).toBe(`radiateur, ${NOTE}`);
    expect(line('2026-01-10')).toBe(`radiateur, ${NOTE}`);
    expect(line('2026-01-09')).toBe('radiateur, aucun relevé ce jour-là');
  });

  it('le total et le reste ne changent pas', () => {
    const d = home();
    d.linky.set('2026-01-20', 30);
    const stopped = splitOf('2026-01-20');
    Object.assign(d.meta, { stopped_rooms: [] });
    const silent = splitOf('2026-01-20');
    expect(silent.radiators[1].why).toBe('absent');
    for (const s of [stopped, silent]) expect(s).toMatchObject({ linky: 30, heating: 10, rest: 20 });
  });
});

describe('« Ma journée » : une chambre non mesurée ne se cache pas dans « Chambres » (#1183)', () => {
  const DAY = '2026-01-20';
  const HOLE = { salon: [all], parents: [all], enfant: [[FIRST, '2026-01-19']] as Span[] };
  const split = (d: Dataset) => {
    d.linky.set(DAY, 50);
    const s = splitOf(DAY);
    return { s, html: text(splitHtml(s, null, false)) };
  };

  it.each(['sans relevé', 'jour estimé'])('%s : le même total que par pièce, dit incomplet, sans son nom', (why) => {
    const read = (d: Dataset) => {
      if (why === 'jour estimé') d.estimated.add(`enfant|${DAY}`);
      return split(d);
    };
    const [rooms, grouped] = inBoth(why === 'jour estimé' ? { ...HOLE, enfant: [all] } : HOLE, [], read);
    expect(rooms.s).toMatchObject({ heating: 20, rest: 30, unmeasured: ['Chambre enfant'] });
    expect(grouped.s).toMatchObject({ heating: 20, rest: 30, unmeasured: [PART] });
    expect(grouped.s.radiators[1]).toMatchObject({ name: PART, kwh: 10, partial: { missing: 1, of: 2 } });
    expect(grouped.html).toContain(`${PART} radiateurs, 1 chambre sur 2 non mesurée ce jour-là`);
    for (const { html } of [rooms, grouped]) expect(html).toContain('sous-total des 2 mesurés sur 3');
    expect(grouped.html).toContain(`dont ${PART}`);
    expect(grouped.html).not.toMatch(/Chambre (enfant|parents)/);
  });

  it('toutes les chambres sans relevé : « Chambres », non mesuré', () => {
    const [, grouped] = inBoth({ salon: [all], parents: HOLE.enfant, enfant: HOLE.enfant }, [], split);
    expect(grouped.s.radiators[1]).toEqual({ key: '__bedrooms__', name: 'Chambres', kwh: null, why: 'absent' });
    expect(grouped.s.unmeasured).toEqual(['Chambres']);
  });

  it('une chambre arrêtée exprès ne manque pas au total ; l’autre, sans relevé, n’est pas dite arrêtée', () => {
    const stop = [{ room: 'enfant', from: DAY }];
    const [, one] = inBoth(HOLE, stop, split);
    expect(one.s.radiators[1]).toEqual({ key: '__bedrooms__', name: 'Chambres', kwh: 10 });
    expect(one.s.unmeasured).toEqual([]);
    const [, both] = inBoth({ ...HOLE, parents: HOLE.enfant }, stop, split);
    expect(both.s.radiators[1]).toMatchObject({ kwh: null, why: 'absent' });
    expect(both.s.unmeasured).toEqual(['Chambres']);
  });

  it('le même nombre de radiateurs mesurés dans les deux vues (#1190)', () => {
    const sub = ({ html }: { html: string }) => /Radiateurs (sous-total(?: des \d+ mesurés sur \d)?)/.exec(html)?.[1];
    const stop = [{ room: 'enfant', from: DAY }];
    // one switched off on purpose is not missing; the others are counted one by one
    expect(inBoth(HOLE, stop, split).map(sub)).toEqual(['sous-total', 'sous-total']);
    const noSalon = { ...HOLE, salon: HOLE.enfant };
    expect(inBoth(noSalon, stop, split).map(sub)).toEqual(Array(2).fill('sous-total des 1 mesurés sur 2'));
    expect(inBoth({ ...noSalon, enfant: [all] }, [], split).map(sub)).toEqual(Array(2).fill('sous-total des 2 mesurés sur 3'));
    expect(inBoth({ salon: [all], parents: HOLE.enfant, enfant: HOLE.enfant }, [], split).map(sub)).toEqual(Array(2).fill('sous-total des 1 mesurés sur 3'));
  });
});
