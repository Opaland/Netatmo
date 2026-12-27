// #800: the part of the service worker that receives a push (public/sw-push.js, loaded into the
// generated worker by `importScripts`, vite.config.ts). The file is run here with a fake worker
// scope: what it shows for a message, a badge on the icon, the page a click opens.
import { describe, expect, it, vi } from 'vitest';
import { openFromWorker } from './pwa';
import { parseRoute } from './router';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const SOURCE = readFileSync(new URL('../public/sw-push.js', import.meta.url), 'utf8');
const SCOPE = 'https://exemple.github.io/energie/';

interface Shown {
  title: string;
  options: { body: string; tag: string; data: { hash: string }; icon: string; badge: string };
}

function worker(o: { badge?: boolean; pages?: { url: string }[] } = {}) {
  const listeners = new Map<string, (e: unknown) => void>();
  const shown: Shown[] = [];
  const setAppBadge = vi.fn(async (_n?: number) => undefined);
  const opened: string[] = [];
  const pages = (o.pages ?? []).map((p) => ({ ...p, focus: vi.fn(async () => undefined), postMessage: vi.fn() }));
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    registration: {
      scope: SCOPE,
      showNotification: async (title: string, options: Shown['options']) => void shown.push({ title, options }),
      getNotifications: async () => shown,
    },
    clients: { matchAll: async () => pages, openWindow: async (url: string) => void opened.push(url) },
    navigator: o.badge === false ? {} : { setAppBadge },
  };
  new Function('self', 'navigator', SOURCE)(self, self.navigator);
  const fire = async (type: string, event: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    expect(waits.length, 'event.waitUntil').toBe(1);
    await Promise.all(waits);
  };
  const push = (message: unknown, raw = false) => fire('push', { data: message === undefined ? null : { json: () => (raw ? JSON.parse(message as string) : message) } });
  const click = (hash: unknown) => {
    const close = vi.fn();
    return fire('notificationclick', { notification: { close, data: { hash } } }).then(() => close);
  };
  return { shown, setAppBadge, opened, pages, push, click };
}

describe('#800 le service worker reçoit une notification', () => {
  it('shows the title, the sentence and keeps the page to open', async () => {
    const w = worker();
    await w.push({ title: 'Veille en hausse', body: 'La consommation de veille monte.', url: '#usages-veille', tag: 'veille' });
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0].title).toBe('Veille en hausse');
    expect(w.shown[0].options).toMatchObject({ body: 'La consommation de veille monte.', tag: 'veille', data: { hash: '#usages-veille' } });
    expect(w.shown[0].options.icon).toBe('icons/icon-192.png');
  });

  it('puts a badge on the icon: the number of notifications waiting', async () => {
    const w = worker();
    await w.push({ title: 'Un', body: 'x', url: '#etat', tag: 'collecte' });
    expect(w.setAppBadge).toHaveBeenLastCalledWith(1);
    await w.push({ title: 'Deux', body: 'x', url: '#etat', tag: 'jeton' });
    expect(w.setAppBadge).toHaveBeenLastCalledWith(2);
    // a browser without badge still shows the notification
    const plain = worker({ badge: false });
    await plain.push({ title: 'Un', body: 'x', url: '#etat', tag: 'collecte' });
    expect(plain.shown).toHaveLength(1);
  });

  it.each([
    ['no data', undefined],
    ['not an object', 'texte'],
    ['null', null],
    ['an array', [1, 2]],
    ['wrong types', { title: 12, body: {}, url: 7, tag: [] }],
  ])('always shows something (a push that shows nothing is punished by the browser): %s', async (_what, message) => {
    const w = worker();
    await w.push(message);
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0].title).toBe('Historique énergie');
    expect(w.shown[0].options.body.length).toBeGreaterThan(10);
    expect(w.shown[0].options.data.hash).toBe('');
    expect(w.shown[0].options.tag).toBe('alerte');
  });

  it('a message that cannot be read is shown as the default one', async () => {
    const w = worker();
    await w.push('{pas du json', true);
    expect(w.shown[0].title).toBe('Historique énergie');
  });

  it.each(['https://exemple.org/', 'javascript:alert(1)', '#a/../b', '//exemple.org', '#', '#Usages', `#${'a'.repeat(81)}`, ' #etat', '#etat?x=1'])('never keeps an address that is not a page of the app: %s', async (url) => {
    const w = worker();
    await w.push({ title: 'T', body: 'B', url, tag: 'jour' });
    expect(w.shown[0].options.data.hash).toBe('');
  });

  it('cuts a text that is too long', async () => {
    const w = worker();
    await w.push({ title: 'T'.repeat(500), body: 'B'.repeat(5000), url: '#etat', tag: 'x'.repeat(50) });
    expect(w.shown[0].title.length).toBeLessThanOrEqual(80);
    expect(w.shown[0].options.body.length).toBeLessThanOrEqual(240);
    expect(w.shown[0].options.tag).toBe('alerte');
  });
});

describe('#800 toucher la notification ouvre l’écran', () => {
  it('opens the app on the page when it is closed', async () => {
    const w = worker();
    const close = await w.click('#historique-jours-2026-12-25');
    expect(close).toHaveBeenCalled();
    expect(w.opened).toEqual([`${SCOPE}#historique-jours-2026-12-25`]);
  });

  it('brings the open app forward and tells it the page', async () => {
    const w = worker({ pages: [{ url: 'https://exemple.github.io/autre-site/' }, { url: `${SCOPE}#accueil` }] });
    await w.click('#usages-veille');
    expect(w.opened).toEqual([]);
    expect(w.pages[0].focus).not.toHaveBeenCalled(); // another site of the same origin (#229)
    expect(w.pages[1].focus).toHaveBeenCalled();
    expect(w.pages[1].postMessage).toHaveBeenCalledWith({ type: 'OPEN_PAGE', hash: '#usages-veille' });
  });

  it('a forged address opens the app itself, nothing else', async () => {
    const w = worker();
    await w.click('https://exemple.org/');
    expect(w.opened).toEqual([SCOPE]);
  });
});

describe('#800 la page ouverte suit la notification touchée', () => {
  it('goes to the page the worker names, when it is one of the app', () => {
    const go = vi.fn();
    openFromWorker({ type: 'OPEN_PAGE', hash: '#usages-veille' }, go);
    expect(go).toHaveBeenCalledWith('#usages-veille');
    expect(parseRoute('#usages-veille')).not.toBeNull();
  });
  it.each([null, 'x', { type: 'AUTRE', hash: '#etat' }, { type: 'OPEN_PAGE' }, { type: 'OPEN_PAGE', hash: 'https://exemple.org' }, { type: 'OPEN_PAGE', hash: '#a b' }, { type: 'OPEN_PAGE', hash: 12 }])('ignores any other message: %j', (data) => {
    const go = vi.fn();
    openFromWorker(data, go);
    expect(go).not.toHaveBeenCalled();
  });
});
