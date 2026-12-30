// « Poêle à bois », the card: a second press before the redraw notes, or takes off, nothing more.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type WoodSettings, parseWood } from '../wood';

const h = vi.hoisted(() => ({ wood: null as unknown, write: null as (() => void) | null, redrawn: 0 }));
vi.mock('../app', () => ({ ds: { source: 'demo', meta: { last_day: '2026-11-08' } }, rerender: () => void h.redrawn++ }));
vi.mock('../ui', () => ({ avgPrice: () => null, esc: String, fmtEur: String, fmtKwh: String, lastDay: () => '2026-11-08', nf0: { format: String } }));
vi.mock('../settings', () => ({ hasToken: () => false }));
vi.mock('./household-secret', () => ({ bindMigrate: () => undefined, checkPlain: () => undefined, plainOffer: () => '', redrawKeepingTyped: (_c: unknown, f: () => void) => f(), saveSecret: async () => undefined, secretWhere: () => '', tokenHint: '' }));
vi.mock('./wood-state', () => ({
  sharedWood: () => parseWood(null),
  woodSettings: () => h.wood,
  woodDraft: () => h.wood,
  woodPersisted: () => true,
  stoveName: () => 'Poêle à bois',
  // the note is sealed: the write ends later, when the test says so
  changeWood: (change: (now: WoodSettings) => WoodSettings) =>
    new Promise<void>((done) => {
      h.write = () => {
        h.wood = parseWood(change(h.wood as WoodSettings));
        done();
      };
    }),
}));
const { mountWood } = await import('./wood');

/** The card with the fields of a purchase; `press` clicks a control as drawn. */
function card() {
  const on = new Map<string, () => void>();
  const field = (sel: string, value = '', dataset = {}) => ({ value, dataset, addEventListener: (_e: string, f: () => void) => void on.set(sel, f) });
  const one: Record<string, unknown> = {
    '#wood-add': field('#wood-add'), '#wood-day': field('', '2026-10-01'), '#wood-steres': field('', '2'), '#wood-species': field('', 'chene'), '#wood-moisture': field('', '20'), '#wood-price': field('', '180'),
  };
  const node = { innerHTML: '', isConnected: true, querySelector: (s: string) => one[s] ?? null, querySelectorAll: (s: string) => (s === '[data-wood-remove]' ? (h.wood as WoodSettings).purchases.map((_, i) => field(`remove${i}`, '', { woodRemove: String(i) })) : []) };
  mountWood(node as unknown as HTMLElement, () => '');
  return (sel: string) => on.get(sel)!();
}
const count = () => (h.wood as WoodSettings).purchases.length;
/** End the writes waiting, one after the other, until none is left. */
async function settle() {
  while (h.write) {
    const w = h.write;
    h.write = null;
    w();
    await new Promise((r) => setTimeout(r));
  }
}

beforeEach(() => {
  h.wood = parseWood(null);
  h.write = null;
  h.redrawn = 0;
});

describe('double appui', () => {
  it('« Noter l’achat » : un seul achat ; l’appui d’après l’enregistrement en note un autre', async () => {
    const press = card();
    press('#wood-add');
    const first = h.write;
    press('#wood-add');
    expect(h.write).toBe(first); // nothing more is written
    await settle();
    expect([count(), h.redrawn]).toEqual([1, 1]);
    press('#wood-add');
    await settle();
    expect(count()).toBe(2);
  });
  it('« Retirer » : un seul des deux achats identiques', async () => {
    const p = { day: '2026-10-01', steres: 2, species: 'chene', moisture: 20, price: 180 };
    h.wood = parseWood({ purchases: [p, p] });
    const press = card();
    press('remove0');
    const first = h.write;
    press('remove0');
    expect(h.write).toBe(first);
    await settle();
    expect(count()).toBe(1);
  });
});
