// ⚙ Contrat et prix: the period in force is the one of the last day of data, whatever is planned after.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractPeriod } from '../offers';

const h = vi.hoisted(() => ({ ds: null as unknown, state: {} as Record<string, unknown>, said: [] as string[], focused: [] as string[] }));
vi.mock('../app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  setState: (p: object) => (h.state = { ...h.state, ...p }),
  keepState: () => undefined,
  rerender: () => undefined,
  activeRooms: () => [],
  onLock: () => undefined,
}));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, waterfallChart: () => undefined }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }), tenantPricesForm: () => '' }));
vi.mock('./settings', () => ({ scopeTag: () => '' }));
vi.mock('../date-field', () => ({ say: (t: string) => h.said.push(t), watchTyping: () => undefined, wholeDate: () => true }));

const { contractSummary, handleChange, handleClick, pricesForm } = await import('./prices');
const { renderOnboarding } = await import('./onboarding');

const past: ContractPeriod = { from: '2022-01-01', offer: 'edf-trv-hphc', kva: 12 };
const current: ContractPeriod = { from: '2025-10-14', offer: 'edf-trv-hphc', kva: 9 };
const planned: ContractPeriod = { from: '2027-02-01', offer: 'edf-trv-base', kva: 6 };
const row = (kva: number) => ({ from: '2020-01-01', to: null, kva, fixedYear: 200, hc: 0.2, hp: 0.2 });
const plain = (s: string) => s.replace(/\s/g, ' ');

function setup(contracts: ContractPeriod[]) {
  const trve = [6, 9, 12, 18].map(row);
  h.ds = {
    source: 'data',
    meta: { first_day: '2022-01-01', last_day: '2026-11-08', rooms: [] },
    records: [],
    tariffs: new Map(),
    pmax: new Map(),
    trve,
    offers: new Map([
      ['edf-trv-hphc', trve],
      ['edf-trv-base', trve.slice(0, 3)],
    ]),
  };
  h.state = { priceMode: 'trve', prices: {}, contracts, contractLocalEdit: false, kva: 9 };
  h.said = [];
  h.focused = [];
}
beforeEach(() => {
  vi.stubGlobal('document', { querySelector: (s: string) => (h.focused.push(s), { focus: () => undefined }) });
});
const add = () => handleClick({ id: 'contract-add', dataset: {} } as unknown as HTMLElement);

describe('un changement de contrat à venir (#1223)', () => {
  it('le résumé dit la période en vigueur au dernier jour de données', () => {
    setup([past, current, planned]);
    expect(plain(contractSummary())).toMatch(/Heures pleines \/ creuses · 9 kVA depuis le 14 oct/);
  });

  it('« + Ajouter un changement » part de la période en vigueur et se range avant celle à venir', () => {
    setup([past, current, planned]);
    add();
    const added = { ...current, from: '2026-11-08' };
    expect(h.state.contracts).toEqual([past, current, added, planned]);
    expect(h.said).toEqual(['Période 3 ajoutée.']);
    expect(h.focused).toEqual(['[data-contract="2"][data-field="from"]']);
  });

  it('sans changement à venir, la période ajoutée est la dernière', () => {
    setup([past, current]);
    add();
    expect(h.state.contracts).toEqual([past, current, { ...current, from: '2026-11-08' }]);
    expect(h.said).toEqual(['Période 3 ajoutée.']);
  });

  it('une liste enregistrée en désordre se lit triée', () => {
    setup([past, planned, current]);
    expect([...pricesForm('t').matchAll(/data-field="from"[^>]*value="([^"]+)"/g)].map((m) => m[1])).toEqual([past.from, current.from, planned.from]);
  });

  it('le premier lancement montre et modifie la période en vigueur', () => {
    setup([past, current, planned]);
    const view = { innerHTML: '' };
    renderOnboarding(view as unknown as HTMLElement, { page: 'bienvenue', step: 4 } as never);
    expect(String(view.innerHTML)).toContain('data-contract="1" data-field="kva"');
    expect(String(view.innerHTML)).toContain('<option value="9" selected>');
  });
});

describe('offre sans tarif officiel à cette puissance (#1221)', () => {
  const base18: ContractPeriod = { from: '2025-10-14', offer: 'edf-trv-base', kva: 18 };
  it('le formulaire prévient sur la période concernée, elle seule', () => {
    setup([past, base18]);
    const rows = pricesForm('t').split('class="contract-row"').slice(1);
    expect(rows.map((r) => r.includes('Prix inconnu'))).toEqual([false, true]);
    expect(rows[1]).toContain('à 18 kVA');
  });

  it('le choix qui rend le prix inconnu est annoncé', () => {
    setup([past, { ...base18, kva: 15 }]);
    handleChange({ dataset: { contract: '1', field: 'kva' }, value: '18' } as unknown as HTMLSelectElement);
    expect(h.said).toEqual([expect.stringMatching(/^Prix inconnu : .* à 18 kVA/)]);
  });

  it('le premier lancement ne promet pas de coûts', () => {
    setup([base18]);
    const view = { innerHTML: '' };
    renderOnboarding(view as unknown as HTMLElement, { page: 'bienvenue', step: 4 } as never);
    expect(String(view.innerHTML)).toContain('Prix inconnu');
    expect(String(view.innerHTML)).not.toContain('Les coûts seront calculés');
  });

  it('des tarifs non chargés ne mettent en cause ni l’offre ni la puissance', () => {
    const NOT_READ = /Tarifs officiels non chargés : ils n’ont pas pu être lus.*réessayer/;
    const welcome = () => {
      const view = { innerHTML: '' };
      renderOnboarding(view as unknown as HTMLElement, { page: 'bienvenue', step: 4 } as never);
      return plain(String(view.innerHTML));
    };
    const offers = () => (h.ds as { offers: Map<string, unknown[]> }).offers;
    // one file out of two: only the period on that offer says so, a power without a price keeps its text
    setup([past, { ...current, offer: 'edf-trv-base' }]);
    offers().delete('edf-trv-base');
    const rows = pricesForm('t').split('class="contract-row"').slice(1);
    expect(rows.map((r) => NOT_READ.test(r))).toEqual([false, true]);
    expect(rows[1]).not.toContain('Vérifiez');
    expect(welcome()).toMatch(NOT_READ);
    // none, with the contract of the household
    setup([]);
    offers().clear();
    (h.ds as { meta: Record<string, unknown> }).meta.contract = [current];
    expect(welcome()).toMatch(NOT_READ);
    expect(welcome()).not.toContain('aucun tarif officiel connu');
  });
});
