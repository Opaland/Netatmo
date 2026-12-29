// « Rapport anonymisé » clicked, then the Rapport page left while its module loads: nothing is
// drawn on the page now shown.
import { afterEach, describe, expect, it, vi } from 'vitest';

const share = vi.hoisted(() => ({ anonDefault: vi.fn((year: number) => year), renderAnonymised: vi.fn() }));
vi.mock('./annual-share', () => share);
vi.mock('../app', () => ({ ds: {}, rerender: () => undefined, setState: () => undefined, state: {}, onDatasetLoaded: () => undefined }));
vi.mock('../charts', () => ({ barChart: () => undefined, escapeHtml: (s: string) => s }));
vi.mock('../ui', () => ({}));
vi.mock('../lazy', () => ({
  lazyCard: async () => undefined,
  lazyAction: async <M>(_btn: unknown, load: () => Promise<M>, run: (m: M) => unknown) => void run(await load()),
}));
vi.mock('./quality', () => ({ cutDays: () => new Set() }));
vi.mock('./offline-rooms', () => ({ comparedYears: () => null, offlineInfo: () => null }));
vi.mock('./wood-state', () => ({ verdictWood: () => null, woodOver: () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const page = (key: string) => ({ dataset: { page: key }, querySelector: () => null });

/** Click « Rapport anonymisé », then show `then` before its module has come. */
async function clickThenShow(then: string) {
  let shown = page('rapport');
  vi.stubGlobal('document', { getElementById: () => shown });
  const report = await import('./report');
  report.handleClick({ id: 'report-anon', dataset: { yearAnon: '2025' } } as unknown as HTMLElement);
  shown = page(then);
  await vi.dynamicImportSettled();
  await new Promise((r) => setTimeout(r));
  report.closeAnonymised();
}

describe('rapport anonymisé pendant que son module se charge', () => {
  it('la page Rapport quittée : rien n’est dessiné sur la nouvelle page', async () => {
    await clickThenShow('accueil');
    expect(share.renderAnonymised).not.toHaveBeenCalled();
  });
  it('resté sur la page Rapport : le rapport anonymisé est dessiné', async () => {
    await clickThenShow('rapport');
    expect(share.renderAnonymised).toHaveBeenCalledOnce();
  });
});
