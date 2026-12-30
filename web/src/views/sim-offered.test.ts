// The values the simulators only offer (prices of the contract, a COP) are not kept as typed when
// another field is: a new tariff would no longer reach the solar panels.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: null as unknown }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  state: { priceMode: 'trve', prices: {}, contracts: [], contractLocalEdit: false, kva: 9 },
  activeRooms: () => [],
  onLock: () => undefined,
  onDatasetLoaded: () => undefined,
  datasetDoc: () => ({ get: () => null, status: () => 'ready', reset: () => undefined }),
}));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => undefined, fmtKwh: String }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }) }));
vi.mock('./offpeak-state', () => ({ offPeakNow: () => null }));
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });

const { mountSolar } = await import('./solar');
const { mountHotWater } = await import('./hotwater');

/** Draws a simulator, types `value` in the field `key`, and gives the page as drawn again. */
function typeIn(mount: (v: HTMLElement) => void, attr: string, key: string, value: string): string {
  let html = '';
  let typed: ((e: unknown) => void) | undefined;
  const fields = () => [...html.matchAll(new RegExp(`data-${attr}="(\\w+)"[^>]*value="([^"]*)"`, 'g'))].map(([, k, v]) => ({ value: v, getAttribute: () => k }));
  let shown: ReturnType<typeof fields> = [];
  const form = { dataset: {}, addEventListener: (_: string, f: (e: unknown) => void) => (typed = f), querySelectorAll: () => shown };
  const view = {
    isConnected: true,
    set innerHTML(v: unknown) {
      html = String(v);
      shown = fields();
    },
    removeAttribute: () => undefined,
    querySelector: (s: string) => (s.endsWith('-form') ? form : null),
  } as unknown as HTMLElement;
  mount(view);
  const field = shown.find((f) => f.getAttribute() === key)!;
  field.value = value;
  typed!({ target: field });
  mount(view);
  return html;
}
const price = (hp: number, hc: number) => new Map([['edf-trv-hphc', [{ from: '2020-01-01', to: null, kva: 9, fixedYear: 200, hp, hc }]]]);

describe('une valeur proposée n’est pas une valeur saisie', () => {
  beforeEach(() => {
    mem.clear();
    h.ds = { source: 'test', meta: { last_day: '2027-01-31', rooms: [] }, records: [], tariffs: new Map(), offers: price(0.21, 0.15) };
  });

  it('panneaux solaires : le coût saisi est gardé, les prix du contrat suivent le nouveau tarif', () => {
    typeIn(mountSolar, 'solar', 'costPerKwc', '2000');
    h.ds = { ...(h.ds as object), offers: price(0.22, 0.16) };
    const page = typeIn(mountSolar, 'solar', 'feedIn', '0,04');
    expect(page).toMatch(/data-solar="costPerKwc"[^>]*value="2000"/);
    expect(page).toMatch(/data-solar="feedIn"[^>]*value="0.04"/);
    expect(page).toMatch(/data-solar="priceHp"[^>]*value="0.22"/);
    expect(page).toMatch(/data-solar="priceHc"[^>]*value="0.16"/);
  });

  it('un prix vraiment saisi reste, et un champ vidé redonne le prix proposé', () => {
    expect(typeIn(mountSolar, 'solar', 'priceHp', '0,3')).toMatch(/data-solar="priceHp"[^>]*value="0.3"/);
    expect(typeIn(mountSolar, 'solar', 'priceHp', '')).toMatch(/data-solar="priceHp"[^>]*value="0.21"/);
  });

  it('chauffe-eau : le COP proposé n’est pas enregistré avec un autre champ', () => {
    typeIn(mountHotWater, 'hw', 'cost', '3000');
    const kept = JSON.parse([...mem.values()][0]);
    expect(kept.cost).toBe(3000);
    expect(kept.cop).toBeNull();
  });
});
