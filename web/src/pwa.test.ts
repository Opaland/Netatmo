import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SwContainer, type SwRegistration, announceUpdate, cachesToClear, createUpdater, reloadApp } from './pwa';
import { IOS_GESTURE, installState } from './install';
import { MANIFEST, SHORTCUTS, THEME_COLOR } from './manifest';
import { parseRoute } from './router';
import { installSteps } from './invite';
import { appCardHtml } from './views/app-card';

// Read from disk (as tokens.test.ts: no @types/node in this project).
const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

// ------------------------------------------------------------------ fakes of the service worker API
class FakeWorker extends EventTarget {
  state = 'installing';
  messages: unknown[] = [];
  postMessage(m: unknown) {
    this.messages.push(m);
  }
}
class FakeReg extends EventTarget implements SwRegistration {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(async () => undefined);
  /** A new version is downloaded, then installed (it waits). */
  newVersion() {
    const w = new FakeWorker();
    this.installing = w;
    this.dispatchEvent(new Event('updatefound'));
    w.state = 'installed';
    this.installing = null;
    this.waiting = w;
    w.dispatchEvent(new Event('statechange'));
    return w;
  }
}
class FakeSw extends EventTarget implements SwContainer {
  constructor(
    public controller: unknown,
    public reg: FakeReg,
  ) {
    super();
  }
  async getRegistration() {
    return this.reg;
  }
  /** The waiting worker takes over (SKIP_WAITING here or in another tab): « activating », then the controller changes. */
  activate() {
    const w = this.reg.waiting;
    this.controller = w;
    this.reg.waiting = null;
    if (w) (w.state = 'activating'), w.dispatchEvent(new Event('statechange'));
    this.dispatchEvent(new Event('controllerchange'));
    return w;
  }
  /** …then its activate event is done: « activated ». */
  activated(w: FakeWorker | null) {
    if (!w) return;
    w.state = 'activated';
    w.dispatchEvent(new Event('statechange'));
  }
}

function setup(controller: unknown = {}) {
  const reg = new FakeReg();
  const sw = new FakeSw(controller, reg);
  const updates: string[] = [];
  const reload = vi.fn();
  const timers: (() => void)[] = [];
  const u = createUpdater({ sw, onUpdate: (k) => updates.push(k), reload, later: (fn) => timers.push(fn) });
  u.watch(reg);
  return { reg, sw, updates, reload, timers, u };
}

describe('nouvelle version (#357)', () => {
  it('announces a version that waits, and never reloads by itself', () => {
    const { reg, updates, reload } = setup();
    reg.newVersion();
    expect(updates).toEqual(['waiting']);
    expect(reload).not.toHaveBeenCalled();
  });

  it('says nothing at the first visit when clients.claim() is seen before « installed » (WebKit under load, PR #438)', () => {
    const { reg, sw, updates } = setup(null);
    const w = new FakeWorker();
    reg.installing = w;
    reg.dispatchEvent(new Event('updatefound'));
    // the first worker already took the page before its « installed » event reached it
    sw.controller = w;
    sw.dispatchEvent(new Event('controllerchange'));
    w.state = 'installed';
    reg.installing = null;
    reg.waiting = w;
    w.dispatchEvent(new Event('statechange'));
    expect(updates).toEqual([]);
    // a real new version later in the same page is still announced
    reg.waiting = null;
    reg.newVersion();
    expect(updates).toEqual(['waiting']);
  });

  it('says nothing at the first visit (no controller yet), even when clients.claim() takes over', () => {
    const { reg, sw, updates, reload } = setup(null);
    reg.newVersion();
    sw.activate(); // clients.claim() of the first installation: null → worker
    expect(updates).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('« Recharger » sends SKIP_WAITING to the waiting worker, then reloads once it has taken over', async () => {
    const { reg, sw, reload, u } = setup();
    const w = reg.newVersion();
    await u.apply();
    expect(w.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(reload).not.toHaveBeenCalled(); // not before the new worker is in charge
    const active = sw.activate();
    // #606: not at the controller change either: the worker is still « activating » (WebKit then
    // leaves the reloaded page with a worker that stays « activating »)
    expect(reload).not.toHaveBeenCalled();
    sw.activated(active);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads only once, even if the fallback fires after the controller change', async () => {
    const { reg, sw, reload, timers, u } = setup();
    reg.newVersion();
    await u.apply();
    sw.activated(sw.activate());
    timers.forEach((t) => t());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('another tab activated the version: this one is not reloaded, its banner says so and its button reloads', async () => {
    const { reg, sw, updates, reload, u } = setup();
    reg.newVersion();
    sw.activate(); // the other tab touched « Recharger »
    expect(updates).toEqual(['waiting', 'elsewhere']);
    expect(reload).not.toHaveBeenCalled();
    await u.apply(); // nothing waits any more
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a version already waiting when the page opens (#334: stuck for days) is announced and can be activated', async () => {
    const reg = new FakeReg();
    reg.waiting = new FakeWorker();
    const sw = new FakeSw({}, reg);
    const updates: string[] = [];
    const u = createUpdater({ sw, onUpdate: (k) => updates.push(k), reload: () => {}, later: () => {} });
    u.watch(reg);
    expect(updates).toEqual(['waiting']);
    await u.apply();
    expect(reg.waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('the build has no forced skipWaiting any more (#334 replaced by the banner)', () => {
    const cfg = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    expect(cfg).not.toMatch(/skipWaiting\s*:\s*true/);
    expect(cfg).toMatch(/registerType:\s*'prompt'/);
  });
});

describe('« Recharger l’application » ne touche qu’au code (#357)', () => {
  const scope = 'https://opaland.github.io/Netatmo/';
  const names = [
    `workbox-precache-v2-${scope}`,
    'workbox-precache-v2-https://opaland.github.io/Autre/', // another Pages site of the account
    'energy-data@Netatmo',
    'energy-tariffs@Netatmo',
    'energy-data@Autre',
    'intuis-history@Netatmo',
  ];
  it('empties this app’s precache and the public tariffs', () => {
    expect(cachesToClear(names, scope, 'energy-tariffs@Netatmo', 'energy-data@Netatmo')).toEqual([`workbox-precache-v2-${scope}`, 'energy-tariffs@Netatmo']);
  });
  it('never the encrypted data kept offline, never another site’s caches', () => {
    const out = cachesToClear(names, scope, 'energy-tariffs@Netatmo', 'energy-data@Netatmo');
    expect(out).not.toContain('energy-data@Netatmo');
    expect(out.some((n) => n.includes('Autre'))).toBe(false);
    // even a misconfiguration naming the data cache as the tariff one keeps it
    expect(cachesToClear(names, scope, 'energy-data@Netatmo', 'energy-data@Netatmo')).not.toContain('energy-data@Netatmo');
  });
  /** Runs reloadApp against fakes; `revived`: the browser revives the registration being removed (Chromium). */
  async function reloadSteps(revived: boolean) {
    const steps: string[] = [];
    const scope = 'https://opaland.github.io/Netatmo/';
    const reg = { scope, unregister: async () => (steps.push('unregister'), true) };
    const worker = Object.assign(new EventTarget(), { state: 'installed' });
    const next = revived ? { ...reg, installing: null, waiting: null } : { installing: worker, waiting: null };
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { getRegistration: async () => reg, register: async (url: string) => (steps.push(`register ${url}`), next) },
    });
    vi.stubGlobal('caches', { keys: async () => [`workbox-precache-v2-${scope}`, 'energy-data'], delete: async (n: string) => (steps.push(`delete ${n}`), true) });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('location', { reload: () => steps.push('reload') });
    try {
      const done = reloadApp();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
      steps.push('—');
      worker.state = 'activated';
      worker.dispatchEvent(new Event('statechange'));
      expect(await done).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    return steps;
  }
  it('#604: registers the current version again and waits for it BEFORE the reload (WebKit empties the origin’s caches without one)', async () => {
    expect(await reloadSteps(false)).toEqual(['delete workbox-precache-v2-https://opaland.github.io/Netatmo/', 'unregister', 'register sw.js', '—', 'reload']);
  });
  it('#604: a revived registration (Chromium) is removed again, then the page reloads', async () => {
    expect(await reloadSteps(true)).toEqual(['delete workbox-precache-v2-https://opaland.github.io/Netatmo/', 'unregister', 'register sw.js', 'unregister', 'reload', '—']);
  });
  it('the card says what is kept', () => {
    const h = appCardHtml({ install: 'installed', persisted: true, offline: true });
    expect(h).toMatch(/clé mémorisée/);
    expect(h).toMatch(/notes chiffrées/);
    expect(h).toMatch(/données chiffrées gardées pour le hors connexion/);
    expect(h).toMatch(/réseau nécessaire/);
  });
});

describe('#639 « Recharger l’application » rend toujours la main', () => {
  let net = new EventTarget();
  // a registration lost by a test is made again before the next one
  afterEach(async () => {
    const last = net;
    stub([], [async () => ({ installing: activated(), waiting: null })]);
    last.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 0));
    vi.unstubAllGlobals();
  });
  const scope = 'https://opaland.github.io/Netatmo/';
  /** The fakes of reloadSteps, with the browser's answers given by the test. */
  function stub(steps: string[], registers: (() => Promise<unknown>)[]) {
    const reg = { scope, unregister: async () => (steps.push('unregister'), true) };
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: {
        getRegistration: async () => reg,
        register: async (url: string) => {
          steps.push(`register ${url}`);
          const next = registers.shift();
          if (!next) throw new Error('register de trop');
          return next();
        },
      },
    });
    vi.stubGlobal('caches', { keys: async () => [], delete: async () => true });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('location', { reload: () => steps.push('reload') });
    net = new EventTarget();
    vi.stubGlobal('addEventListener', net.addEventListener.bind(net));
  }
  const activated = () => Object.assign(new EventTarget(), { state: 'activated' });

  it('un register() qui lève après unregister() : réinscription tentée avant le message, le bandeau revient', async () => {
    const steps: string[] = [];
    const again = { installing: activated(), waiting: null };
    stub(steps, [async () => Promise.reject(new TypeError('réseau coupé')), async () => again]);
    try {
      expect(await reloadApp()).toBe('Rechargement impossible : réseau coupé');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(steps).toEqual(['unregister', 'register sw.js', 'register sw.js']);
    const shown: string[] = [];
    announceUpdate('waiting', () => {}, (k) => shown.push(k));
    expect(shown).toEqual(['waiting']);
  });

  it('la réinscription échoue aussi : le message quand même, et le bandeau n’est plus bloqué', async () => {
    const steps: string[] = [];
    const down = async () => Promise.reject(new TypeError('réseau coupé'));
    stub(steps, [down, down]);
    try {
      expect(await reloadApp()).toBe('Rechargement impossible : réseau coupé');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(steps).toEqual(['unregister', 'register sw.js', 'register sw.js']);
    const shown: string[] = [];
    announceUpdate('elsewhere', () => {}, (k) => shown.push(k));
    expect(shown).toEqual(['elsewhere']);
  });

  // #649 n° 2 (a): seen red, nothing registered the worker again before the next load, which in WebKit
  // empties the caches of the origin (#604), the offline copy of the encrypted data included
  it('la réinscription échoue aussi : refaite au retour du réseau, une seule fois, sans faux bandeau', async () => {
    const steps: string[] = [];
    const down = async () => Promise.reject(new TypeError('réseau coupé'));
    const worker = Object.assign(new EventTarget(), { state: 'installing' });
    stub(steps, [down, down, async () => ({ installing: worker, waiting: null })]);
    const shown: string[] = [];
    const announce = () => announceUpdate('elsewhere', () => {}, (k) => shown.push(k));
    try {
      await reloadApp();
      steps.length = 0;
      net.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 0));
      expect(steps).toEqual(['register sw.js']);
      announce(); // our own worker claims the page
      expect(shown).toEqual([]);
      worker.state = 'activated';
      worker.dispatchEvent(new Event('statechange'));
      await new Promise((r) => setTimeout(r, 0));
      announce();
      expect(shown).toEqual(['elsewhere']);
      net.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 0));
      expect(steps).toEqual(['register sw.js']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('la réinscription échoue aussi, puis un second appui : réinscrit d’abord, jamais rechargé sans inscription', async () => {
    const steps: string[] = [];
    const down = async () => Promise.reject(new TypeError('réseau coupé'));
    stub(steps, [down, down, down, async () => ({ installing: activated(), waiting: null })]);
    try {
      await reloadApp();
      steps.length = 0;
      expect(await reloadApp()).toMatch(/^Rechargement impossible/);
      expect(steps).toEqual(['register sw.js']);
      net.dispatchEvent(new Event('online')); // back to normal for the tests that follow
      await new Promise((r) => setTimeout(r, 0));
      expect(steps).toEqual(['register sw.js', 'register sw.js']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // #649 n° 2 (b): seen red, after 15 s the app's own worker was announced as another tab's version
  it('un service worker réinscrit qui met plus de 15 s : le message à 15 s, mais pas de « autre onglet » quand il s’active', async () => {
    vi.useFakeTimers();
    const steps: string[] = [];
    const slow = Object.assign(new EventTarget(), { state: 'installing' });
    stub(steps, [async () => Promise.reject(new TypeError('réseau coupé')), async () => ({ installing: slow, waiting: null })]);
    const shown: string[] = [];
    const announce = () => announceUpdate('elsewhere', () => {}, (k) => shown.push(k));
    try {
      const done = reloadApp();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await done).toBe('Rechargement impossible : réseau coupé');
      announce(); // clients.claim(), while it is still « activating »
      expect(shown).toEqual([]);
      slow.state = 'activated';
      slow.dispatchEvent(new Event('statechange'));
      await vi.advanceTimersByTimeAsync(0);
      announce();
      expect(shown).toEqual(['elsewhere']);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  // register() resolves before the precache is downloaded: a failed download ends the worker « redundant »,
  // and the browser removes the registration
  const failing = async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing' });
    setTimeout(() => {
      worker.state = 'redundant';
      worker.dispatchEvent(new Event('statechange'));
    }, 0);
    return { installing: worker, waiting: null };
  };

  it('le précache du nouveau service worker échoue : jamais rechargé, réinscrit, message', async () => {
    const steps: string[] = [];
    stub(steps, [failing, async () => ({ installing: activated(), waiting: null })]);
    expect(await reloadApp()).toMatch(/^Rechargement impossible/);
    expect(steps).toEqual(['unregister', 'register sw.js', 'register sw.js']);
  });

  it('le précache échoue aussi à la réinscription : un second appui ne recharge pas, refaite au retour du réseau', async () => {
    const steps: string[] = [];
    stub(steps, [async () => Promise.reject(new TypeError('réseau coupé')), failing, failing, async () => ({ installing: activated(), waiting: null })]);
    expect(await reloadApp()).toBe('Rechargement impossible : réseau coupé');
    steps.length = 0;
    expect(await reloadApp()).toMatch(/^Rechargement impossible : le site ne répond pas/);
    expect(steps).toEqual(['register sw.js']);
    net.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 0));
    expect(steps).toEqual(['register sw.js', 'register sw.js']);
    net.dispatchEvent(new Event('online')); // made again: nothing left to do
    await new Promise((r) => setTimeout(r, 0));
    expect(steps).toEqual(['register sw.js', 'register sw.js']);
  });

  it('une inscription ressuscitée (Chromium) qui garde une version en attente : retirée, rechargée sans attendre son activation', async () => {
    const steps: string[] = [];
    const waiting = Object.assign(new EventTarget(), { state: 'installed' }); // never activated: nothing sends SKIP_WAITING
    const revived = { active: activated(), installing: null, waiting, unregister: async () => (steps.push('unregister'), true) };
    stub(steps, [async () => revived]);
    try {
      const done = reloadApp();
      const first = await Promise.race([done, new Promise((r) => setTimeout(() => r('attente'), 200))]);
      expect(first).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(steps).toEqual(['unregister', 'register sw.js', 'unregister', 'reload']);
    // while the page reloads, the worker reloadApp leaves claims it: no banner for that one
    const shown: string[] = [];
    announceUpdate('elsewhere', () => {}, (k) => shown.push(k));
    expect(shown).toEqual([]);
  });
});

describe('installer (#357)', () => {
  it('offers nothing once installed or opened from the icon', () => {
    expect(installState({ standalone: true, installed: false, prompt: true, ios: false })).toBe('installed');
    expect(installState({ standalone: false, installed: true, prompt: true, ios: false })).toBe('installed');
    expect(appCardHtml({ install: 'installed', persisted: null, offline: true })).not.toMatch(/Installer/);
  });
  it('a button when the browser offers the installation, the Safari gesture on iPhone, never an idle button', () => {
    expect(installState({ standalone: false, installed: false, prompt: true, ios: false })).toBe('prompt');
    expect(appCardHtml({ install: 'prompt', persisted: null, offline: true })).toMatch(/id="install-app"/);
    expect(installState({ standalone: false, installed: false, prompt: false, ios: true })).toBe('ios');
    const ios = appCardHtml({ install: 'ios', persisted: null, offline: true });
    expect(ios).not.toMatch(/id="install-app"/);
    expect(ios).toMatch(/Partager/);
    expect(ios).toMatch(/Sur l'écran d'accueil|Sur l&#39;écran d&#39;accueil/);
  });
  it('the iPhone gesture is the one of the invitation (installSteps)', () => {
    expect(installSteps()).toContain(IOS_GESTURE.replace(/^Dans/, 'dans'));
  });
  it('says whether the browser keeps the storage', () => {
    expect(appCardHtml({ install: 'installed', persisted: true, offline: true })).toMatch(/garde le stockage/);
    expect(appCardHtml({ install: 'installed', persisted: false, offline: true })).toMatch(/peut effacer/);
    expect(appCardHtml({ install: 'installed', persisted: null, offline: false })).toMatch(/Pas encore prête hors connexion/);
  });
});

describe('manifeste (#357)', () => {
  it('has an id and shortcuts to real pages', () => {
    expect(MANIFEST.id).toBe('./');
    expect(MANIFEST.shortcuts.length).toBeGreaterThanOrEqual(3);
    for (const s of MANIFEST.shortcuts) {
      expect(s.url).toMatch(/^\.\/#/);
      expect(parseRoute(s.url.slice(2))).not.toBeNull();
    }
    expect(SHORTCUTS.map((s) => s.hash)).toEqual(['accueil', 'pieces', 'usages', 'etat']);
  });
  it('shows the install sheet one screenshot per form, at its real size, never precached', () => {
    expect(MANIFEST.screenshots.map((s) => s.form_factor).sort()).toEqual(['narrow', 'wide']);
    for (const s of MANIFEST.screenshots) {
      const png = (readFileSync as unknown as (u: URL) => { readUInt32BE: (at: number) => number })(new URL(`../public/${s.src}`, import.meta.url));
      expect(s.sizes).toBe(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
    }
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    expect(config).toContain("globIgnores: ['screenshots/**']");
  });
  it('keeps a maskable icon', () => {
    expect(MANIFEST.icons.some((i) => 'purpose' in i && i.purpose === 'maskable')).toBe(true);
  });
  it('theme colour = the light page surface of the tokens and of index.html', () => {
    const primitives = readFileSync(new URL('./styles/tokens.primitives.css', import.meta.url), 'utf8');
    const tokens = readFileSync(new URL('./styles/tokens.css', import.meta.url), 'utf8');
    const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(tokens).toMatch(/--surface-page:\s*var\(--paper-1\)/);
    expect(primitives).toContain(`--paper-1: ${THEME_COLOR};`);
    expect(index).toContain(`<meta name="theme-color" content="${THEME_COLOR}" media="(prefers-color-scheme: light)" />`);
    expect(MANIFEST.theme_color).toBe(THEME_COLOR);
  });
});

describe('#800 la pastille de l’icône s’efface à l’ouverture', () => {
  it('clears the badge where the system has one, and never fails where it has none', async () => {
    const { clearBadge } = await import('./pwa');
    const clearAppBadge = vi.fn(async () => undefined);
    clearBadge({ clearAppBadge });
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(() => clearBadge({})).not.toThrow();
    expect(() => clearBadge({ clearAppBadge: () => Promise.reject(new Error('refusé')) })).not.toThrow();
  });
  it('the generated worker loads the push handlers', async () => {
    const fsName = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
    expect(readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')).toContain("importScripts: ['sw-push.js']");
  });
});
