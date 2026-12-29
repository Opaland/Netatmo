// #1196: the humidity page judges the rooms one lives in like the cellar; the bedrooms stay grouped and hidden until
// the deliberate gesture; an outdoor module is never judged.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: null as unknown, loaded: [] as (() => void)[], state: { comfortThreshold: 19, roomModuleMap: {} as Record<string, string>, view: 'confort' } }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  state: h.state,
  COMFORT_THRESHOLDS: [19],
  activeRooms: () => (h.ds as { meta: { rooms: unknown[] } }).meta.rooms,
  rawRooms: () => [],
  householdStatus: () => ({ active: false }),
  datasetDoc: () => ({ status: () => 'loaded', get: () => null }),
  onDatasetLoaded: (f: () => void) => h.loaded.push(f),
  onLock: () => {},
  onDatasetChange: () => {},
  rerender: () => {},
  setState: (p: object) => Object.assign(h.state, p),
}));
vi.stubGlobal('document', { documentElement: {}, getElementById: () => null });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

import { addDays } from './aggregate';
import { humidityModules } from './comfort';
import type { Station } from './data';
import { BEDROOMS_ID, householdStation } from './household';
import { handleChange, handleClick, renderComfort } from './views/comfort';

const LAST = '2026-01-31';
const MODULES = {
  out: { name: 'Extérieur', type: 'NAModule1', indoor: false },
  salon: { name: 'Salon', type: 'NAMain', indoor: true },
  kids: { name: 'Chambre enfants', type: 'NAModule4', indoor: true },
  parents: { name: 'Chambre parentale', type: 'NAModule4', indoor: true },
  cave: { name: 'Cave', type: 'NAModule4', indoor: true },
  garage: { name: 'Garage', type: 'NAModule4', indoor: true },
};
type Hum = Partial<Record<keyof typeof MODULES, number | null>>;

/** 90 days (or the last `read`) at a constant humidity per module, 20 °C. */
function load(hum: Hum, rooms: { id: string; name: string }[] = [], read = 90) {
  const daily: Record<string, Record<string, (number | null)[]>> = {};
  const hours: Record<string, Record<string, { n: number; humid: number }>> = {};
  for (const [k, v] of Object.entries(hum)) {
    daily[k] = {};
    hours[k] = {};
    for (let i = 0; i < read; i++) {
      const d = addDays(LAST, -i);
      daily[k][d] = [19, 21, 20, v, null];
      hours[k][d] = { n: 24, humid: v !== null && v > 65 ? 24 : 0 };
    }
  }
  h.ds = {
    records: [], temps: new Map(), weather: new Map(),
    meta: { last_day: LAST, years: [], rooms: rooms.map((r) => ({ ...r, category: 'heating', module_types: [] })) },
    station: { modules: Object.fromEntries(Object.keys(hum).map((k) => [k, MODULES[k as keyof typeof MODULES]])), daily, hours, nightly: {} },
  };
  h.loaded.forEach((f) => f()); // forgets the gesture, as opening the data does
}
function show(sub: 'humidite' | null) {
  const view = { innerHTML: '' };
  renderComfort(view as unknown as HTMLElement, sub);
  return String(view.innerHTML);
}
/** The verdict of a card, without what names the module. */
const verdictOf = (page: string, name: string) => page.split('<section').find((c) => c.includes(`Humidité — ${name} `))?.match(/class="verdict verdict-.*?<\/div>/s)?.[0];

describe('humidité des pièces où l’on vit (#1196)', () => {
  beforeEach(() => (h.state.roomModuleMap = {}));

  it('le salon reçoit le même verdict sur 90 jours que la cave, sur la page et dans la synthèse', () => {
    load({ salon: 75, cave: 75 });
    const page = show('humidite');
    expect(verdictOf(page, 'Salon')).toMatch(/au-dessus de 70\s% depuis 90 jours\s: risque de moisissure, aérer/);
    expect(verdictOf(page, 'Salon')).toBe(verdictOf(page, 'Cave'));
    expect(show(null)).toContain('Humidité · Salon');
  });

  it('un salon sec n’alerte pas, et un module sans relevé n’est pas dit sec', () => {
    load({ salon: 50 });
    expect(verdictOf(show('humidite'), 'Salon')).toMatch(/verdict-low.*Pas d.*humidité prolongée/s);
    load({ salon: null });
    expect(verdictOf(show('humidite'), 'Salon')).toMatch(/verdict-mid.*Pas de relevé d’humidité/s);
  });

  it('trop peu de jours relevés : le dit, cave comprise, sans conclure ni taire ce qui est relevé', () => {
    load({ salon: 50, cave: 50 }, [], 3);
    for (const name of ['Salon', 'Cave']) {
      expect(verdictOf(show('humidite'), name)).toMatch(/verdict-mid.*Trop peu de relevés pour juger de l’humidité \(3 jours sur 90\)\./s);
      expect(verdictOf(show('humidite'), name)).toContain('en 3 jours relevés');
    }
    expect(show(null)).toContain('Trop peu de relevés');
    expect(show('humidite') + show(null)).not.toContain('humidité prolongée');
    load({ cave: 75 }, [], 3);
    expect(verdictOf(show('humidite'), 'Cave')).toMatch(/\(3 jours sur 90\)\s; 3 avec au moins 12\sh au-dessus de 65/);
    // a damp spell already long is said, whatever is missing before it
    load({ cave: 75 }, [], 8);
    expect(verdictOf(show('humidite'), 'Cave')).toMatch(/verdict-high.*depuis 8 jours\s: risque de moisissure/s);
  });

  it('les chambres : une seule carte, sans nom ni chiffre, jusqu’au geste', () => {
    load({ salon: 50, kids: 75, parents: 75 });
    expect(show('humidite')).toContain('Humidité — Chambres');
    expect(show(null)).toContain('2 chambres');
    for (const text of [show('humidite'), show(null)]) {
      expect(text).not.toMatch(/Chambre (enfants|parentale)|risque de moisissure/);
    }
    expect(show('humidite').match(/data-comfort="show-bedrooms"/g)).toHaveLength(1);
    handleClick({ dataset: { comfort: 'show-bedrooms' } } as unknown as HTMLElement);
    const page = show('humidite');
    expect(verdictOf(page, 'Chambre enfants')).toContain('risque de moisissure');
    expect(verdictOf(page, 'Chambre parentale')).toContain('risque de moisissure');
    expect(page).not.toContain('show-bedrooms');
    expect(show(null)).toContain('Humidité · Chambre enfants');
  });

  it('vue « Chambres » : le module regroupé reste masqué lui aussi', () => {
    load({ salon: 50, kids: 75, parents: 75 });
    const ds = h.ds as { station: Station };
    ds.station = householdStation(ds.station);
    for (const text of [show('humidite'), show(null)]) expect(text).not.toContain('risque de moisissure');
    expect(show('humidite').match(/data-comfort="show-bedrooms"/g)).toHaveLength(1);
  });

  it('un module « Cave » lié à une chambre suit la règle des chambres', () => {
    h.state.roomModuleMap = { r1: 'cave' };
    load({ salon: 50, cave: 75 }, [{ id: 'r1', name: 'Chambre bleue' }]);
    expect(show('humidite')).toContain('Humidité — Chambres');
    expect(show('humidite')).not.toMatch(/Cave|Chambre bleue/);
  });

  it('un module lié à la fois au salon et à une chambre reste masqué', () => {
    h.state.roomModuleMap = { r0: 'cave', r1: 'cave' };
    load({ cave: 75 }, [{ id: 'r0', name: 'Salon' }, { id: 'r1', name: 'Chambre bleue' }]);
    for (const text of [show('humidite'), show(null)]) expect(text).not.toContain('risque de moisissure');
  });

  it('vue « Chambres » : changer ou remettre à zéro les liens affichés garde ceux des chambres', () => {
    h.state.roomModuleMap = { r1: 'cave', r0: 'garage' };
    load({ salon: 50, garage: 50 }, [{ id: 'r0', name: 'Salon' }]);
    (h.ds as { roomMap: Map<string, string> }).roomMap = new Map([['r1', BEDROOMS_ID]]);
    handleChange({ dataset: { mapRoom: 'r0' }, value: 'salon' } as unknown as HTMLSelectElement);
    expect(h.state.roomModuleMap).toEqual({ r1: 'cave', r0: 'salon' });
    handleClick({ dataset: { comfort: 'reset-map' } } as unknown as HTMLElement);
    expect(h.state.roomModuleMap).toEqual({ r1: 'cave' });
  });

  it('un module extérieur n’est jamais jugé, ni un garage sans pièce liée', () => {
    expect(humidityModules(MODULES)).toEqual(['cave', 'salon', 'kids', 'parents']);
    expect(humidityModules(MODULES, ['cave', 'garage'])).toEqual(['salon', 'kids', 'parents', 'cave', 'garage']);
    // even declared indoor by mistake, the outdoor type is left out
    expect(humidityModules({ x: { ...MODULES.out, indoor: true } })).toEqual([]);
    load({ out: 95 });
    expect(show('humidite')).toContain('aucun dans ces données');
    expect(show(null)).not.toContain('Humidité ·');
  });

  it('le texte dit les seuils indicatifs et ne parle jamais de santé', () => {
    load({ salon: 75, cave: 68, kids: 75 });
    for (const text of [show('humidite'), show(null)]) expect(text).not.toMatch(/santé|asthm|allerg|malad|médec|respiratoire/i);
    expect(verdictOf(show('humidite'), 'Salon')).toContain('(seuil indicatif)');
    expect(show('humidite')).toContain('seuils indicatifs');
  });
});
