// The months announced under the alert threshold (Analyse → « Jours inhabituels »), on 30 December.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ds: null as unknown }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  state: { priceMode: 'trve', prices: {}, contracts: [], contractLocalEdit: false, kva: 9 },
  activeRooms: () => [{ id: 'wh', name: 'Ballon', category: 'water_heater' }],
  onLock: () => undefined,
  rerender: () => undefined,
}));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => undefined, fmtKwh: String }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }) }));

const { hcAlerts, waterHeaterCard } = await import('./waterheater');

describe('part en heures creuses du chauffe-eau, au 30 décembre', () => {
  it('un seul soir de décembre dernier n’alerte pas sur tout un mois', () => {
    const wh = new Map<string, [number, number, number]>([['2025-12-31', [0, 4, 1]]]);
    for (let m = 1; m <= 12; m++) wh.set(`2026-${String(m).padStart(2, '0')}-10`, [0, 0.2, 9.8]);
    h.ds = { source: 'test', meta: { has_tariffs: true, last_day: '2026-12-30', rooms: [{ id: 'wh', category: 'water_heater' }] }, records: [], tariffs: new Map([['wh', wh]]), offers: new Map() };
    expect(hcAlerts()).toBe('');
    expect(waterHeaterCard()).not.toContain('(bas)');
    wh.set('2026-02-10', [0, 4, 6]);
    expect(hcAlerts().replace(/\s/g, ' ')).toContain('févr. 2026 (60 %)');
  });
});
