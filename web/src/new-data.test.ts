// New data since the app was opened (a nightly collection): the app is resumed rather than
// reopened on a phone, so it looks again on coming back and offers to show it.
import { describe, expect, it, vi } from 'vitest';
import { createDataWatch, refreshData } from './new-data';

const ds = (updated: string) => ({ source: 'data', key: {}, meta: { updated } }) as never;

function setup(current: unknown, remote: () => Promise<string | undefined>) {
  let now = 1_000_000;
  const onNewer = vi.fn();
  const read = vi.fn(remote);
  const watch = createDataWatch({ current: () => current as never, read, onNewer, now: () => now });
  return { watch, onNewer, read, later: (ms: number) => (now += ms) };
}

describe('nouvelles données', () => {
  it('une collecte plus récente est signalée', async () => {
    const shown = ds('2026-11-08T04:00:00+00:00');
    const { watch, onNewer } = setup(shown, async () => '2026-11-09T04:00:00+00:00');
    await watch.check();
    expect(onNewer).toHaveBeenCalledWith(shown, false);
  });
  it.each(['2026-11-08T04:00:00+00:00', '2026-11-07T04:00:00+00:00', undefined])('rien pour %s', async (remote) => {
    const { watch, onNewer } = setup(ds('2026-11-08T04:00:00+00:00'), async () => remote);
    await watch.check();
    expect(onNewer).not.toHaveBeenCalled();
  });
  it('rien quand l’application est verrouillée, et rien n’est demandé', async () => {
    const { watch, read } = setup(null, async () => 'z');
    await watch.check();
    expect(read).not.toHaveBeenCalled();
  });
  it('une lecture qui échoue (hors connexion) est ignorée', async () => {
    const { watch, onNewer } = setup(ds('a'), async () => Promise.reject(new Error('réseau')));
    await watch.check();
    expect(onNewer).not.toHaveBeenCalled();
  });
  it('pas plus d’une lecture toutes les cinq minutes', async () => {
    const { watch, read, later } = setup(ds('a'), async () => 'a');
    await watch.check();
    later(60_000);
    await watch.check();
    expect(read).toHaveBeenCalledTimes(1);
    later(5 * 60_000);
    await watch.check();
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('une lecture ratée ne retarde pas celle du retour en ligne (#1125)', async () => {
    let online = false;
    const { watch, onNewer, later } = setup(ds('a'), async () => (online ? 'b' : Promise.reject(new Error('hors ligne'))));
    await watch.check();
    online = true;
    later(20_000);
    await watch.check(); // the 'online' event
    expect(onNewer).toHaveBeenCalledTimes(1);
  });
  it('deux retours en même temps : une seule lecture', async () => {
    const { watch, read } = setup(ds('a'), async () => 'a');
    await Promise.all([watch.check(), watch.check()]);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('les données affichées ont changé pendant la lecture : rien', async () => {
    let shown: unknown = ds('a');
    const onNewer = vi.fn();
    const watch = createDataWatch({
      current: () => shown as never,
      read: async () => {
        shown = null; // locked while reading
        return 'z';
      },
      onNewer,
      now: () => 1_000_000,
    });
    await watch.check();
    expect(onNewer).not.toHaveBeenCalled();
  });
});

describe('#1164 un écran servi en partie par la copie de cet appareil', () => {
  const mixed = { source: 'data', key: {}, meta: { updated: 'b' }, reading: { metaKept: false, mixed: true } } as never;
  it('même collecte : « Actualiser » est proposé quand même', async () => {
    const { watch, onNewer } = setup(mixed, async () => 'b');
    await watch.check();
    expect(onNewer).toHaveBeenCalledWith(mixed, true);
  });
  it('une actualisation réussie de la même collecte ne la repropose pas sans fin', async () => {
    const next = { source: 'data', key: {}, meta: { updated: 'a' }, reading: { metaKept: false, mixed: false } };
    const shown = ds('a');
    await refreshData(shown, { current: () => shown, load: async () => next as never, forget: () => {}, show: () => {} });
    next.reading.mixed = true; // a document slow every time, read again by the view
    const { watch, onNewer, later } = setup(next, async () => 'a');
    await watch.check();
    expect(onNewer).not.toHaveBeenCalled();
    next.meta.updated = '0'; // a newer collection is still offered
    later(6 * 60_000);
    await watch.check();
    expect(onNewer).toHaveBeenCalledWith(next, false);
  });
  it('la copie de l’appareil, plus récente que l’écran, est montrée et le reste proposé', async () => {
    const shown = ds('a');
    const next = { source: 'data', key: {}, meta: { updated: 'b' }, reading: { metaKept: true, mixed: false } };
    const show = vi.fn();
    await refreshData(shown, { current: () => shown, load: async () => next as never, forget: () => {}, show });
    expect(show).toHaveBeenCalledWith(next);
    const { watch, onNewer } = setup(next, async () => 'b');
    await watch.check();
    expect(onNewer).toHaveBeenCalledWith(next, true);
  });
  it.each([
    ['mêlées', { metaKept: false, mixed: true }],
    ['toutes en cache', { metaKept: true, mixed: false }],
  ])('« Actualiser » avec des données %s échoue sans rien changer', async (_, reading) => {
    const calls: string[] = [];
    const shown = ds('b');
    const next = { source: 'data', key: {}, meta: { updated: 'b' }, reading } as never;
    await expect(
      refreshData(shown, { current: () => shown, load: async () => next, forget: () => calls.push('forget'), show: () => calls.push('show') }),
    ).rejects.toThrow('copie de cet appareil');
    expect(calls).toEqual([]);
  });
});

describe('« Actualiser »', () => {
  it('oublie les documents lus à la demande avant de redessiner (même clé, mêmes caches)', async () => {
    const calls: string[] = [];
    const shown = ds('a');
    await refreshData(shown, {
      current: () => shown,
      load: async () => (calls.push('load'), ds('b')),
      forget: () => calls.push('forget'),
      show: () => calls.push('show'),
    });
    expect(calls).toEqual(['load', 'forget', 'show']);
  });
  it('verrouillée pendant la lecture : rien', async () => {
    const calls: string[] = [];
    await refreshData(ds('a'), { current: () => null, load: async () => ds('b'), forget: () => calls.push('forget'), show: () => calls.push('show') });
    expect(calls).toEqual([]);
  });
});
