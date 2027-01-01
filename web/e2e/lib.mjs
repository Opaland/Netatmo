// #353: what every end-to-end script needs, in one place: the preview server, the « view ready »
// signal (#260) instead of fixed delays, the demo opening (optionally on a named fixture) and
// the axe audit. New scripts use it; the older ones move to it when they are touched.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { assertFreshDist } from './dist-a-jour.mjs';

/** Start `vite preview` on `port` (after `npm run build`); resolves with { base, stop }. */
export async function startPreview(port) {
  assertFreshDist(); // #361: never test an older build than the sources
  const busy = await fetch(`http://localhost:${port}/`).then(
    () => true,
    () => false,
  );
  if (busy) throw new Error(`le port ${port} est déjà utilisé, définir E2E_PORT`);
  // --bypass-lock: Vite (8.4) refuses a second preview of the project, a check against a forgotten one. Ours
  // only read dist/, each on its own port: the gate runs several at once (scripts/porte.mjs)
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'ignore' });
  let exited = false;
  server.on('exit', () => (exited = true));
  process.on('exit', () => server.kill()); // a script that throws does not leave the port taken
  const base = `http://localhost:${port}/`;
  for (let i = 0; i < 100; i++) {
    if (exited) throw new Error(`le serveur de prévisualisation s'est arrêté (port ${port})`);
    try {
      if ((await fetch(base)).ok) return { base, stop: () => server.kill() };
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  server.kill();
  throw new Error('le serveur de prévisualisation ne répond pas');
}

/** The view shown is drawn and everything it started in the background has settled (#260). */
export async function ready(page, timeout = 30000) {
  const drawn = () => page.waitForSelector('#view[data-page][data-ready]', { state: 'attached', timeout });
  await drawn();
  // what was typed is written too: a note is sealed under a lock (local-store.ts), the page drawn again after
  await page.evaluate(async () => {
    for (let q = await navigator.locks.query(); q.held.length || q.pending.length; q = await navigator.locks.query()) await new Promise((r) => setTimeout(r, 10));
  });
  return drawn();
}

/** Two animation frames: a click's re-render (and its « not ready » mark) has happened. */
export const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/**
 * What the app puts off after an event (a `setTimeout` of 0: settle.ts, the redraws of main.ts) has
 * run: our timer is queued after its own. The app sees the press or the key before what comes next.
 */
export const turn = (page) => page.evaluate(() => new Promise((r) => setTimeout(() => setTimeout(r))));

/** `turn`, then the view it may have drawn again is ready (never a fixed delay, AGENTS.md §4). */
export async function settled(page) {
  await turn(page);
  await ready(page);
}

/**
 * Show the page at `hash` (« outils-teletravail ») and wait until it is ready. The page shown
 * may differ (a route redirected in tenant mode or in the simple view): returns its key.
 */
export async function goto(page, hash, timeout = 30000) {
  // The view drawn now is marked; the page is ready once a NEW view is drawn and settled. When
  // nothing is redrawn (already there, or a route that the app maps to the page shown, like the
  // meter pages in tenant mode), the marked view counts after a grace second.
  const t0 = await page.evaluate((h) => {
    const view = document.getElementById('view');
    if (view) view.dataset.e2eOld = '';
    if (location.hash !== `#${h}`) location.hash = `#${h}`;
    return performance.now();
  }, hash);
  await page.waitForFunction(
    (t0) => {
      const v = document.getElementById('view');
      return !!v && v.hasAttribute('data-ready') && v.dataset.page !== undefined && (v.dataset.e2eOld === undefined || performance.now() - t0 > 1000);
    },
    t0,
    { timeout, polling: 50 },
  );
  return page.evaluate(() => document.getElementById('view')?.dataset.page ?? '');
}

/** Open the demo from the lock screen (`fixture`: a folder of web/dist/demo-fixtures, #353). */
export async function openDemo(page, base, fixture = null, hash = '') {
  // #1249: a fixture built at a fixed date is read at that date (collector/fixtures.py PINNED)
  const pinned = fixture && new URL(`../dist/demo-fixtures/${fixture}/today.txt`, import.meta.url);
  if (pinned && existsSync(pinned)) await page.clock.setFixedTime(new Date(`${readFileSync(pinned, 'utf8').trim()}T12:00:00+01:00`));
  await page.goto(`${base}${fixture ? `?fixture=${encodeURIComponent(fixture)}` : ''}${hash ? `#${hash}` : ''}`);
  await page.getByRole('button', { name: /données de démonstration/ }).click();
  await page.waitForSelector('header.top', { timeout: 60000 });
  await ready(page, 60000);
}

/** Open real data from the lock screen with the passphrase (key not remembered). */
export async function openData(page, base, passphrase, hash = '') {
  await page.goto(`${base}${hash ? `#${hash}` : ''}`);
  await page.locator('#pass').fill(passphrase);
  const remember = page.locator('#remember');
  if (await remember.isChecked()) await remember.uncheck();
  await page.locator('#unlock button.primary').click();
  await page.waitForSelector('header.top', { timeout: 120000 }).catch(async (e) => {
    throw new Error(`données non ouvertes, à l’écran : « ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300)} » (${e.message.split('\n')[0]})`);
  });
  await ready(page, 120000);
}

/**
 * #745: the structure rules axe files under « best-practice » (not a WCAG tag) and rates
 * « moderate »: every content in a landmark (`region`: the sub-page title was outside <main>, so
 * jumping to the main content skipped it; 1.3.1, 2.4.1) and no skipped heading level
 * (`heading-order`). Run on every audit and reported whatever their impact.
 */
export const STRUCTURE_RULES = ['region', 'heading-order'];

/**
 * #1201: the text read on a control is in its name (WCAG 2.5.3, voice control). axe 4.14 runs it with
 * the WCAG 2.1 A tag; asked for by name, it does not hang on how axe files it. Checked by the sweep's selfTest.
 */
export const NAME_RULE = 'label-content-name-mismatch';

/**
 * The axe run of every audit (one place, AGENTS.md §5): WCAG 2.1 A / AA (and AAA contrast when
 * `enhanced`: then only it), plus STRUCTURE_RULES and NAME_RULE, minus `without`. `kept(v)` says which violations count.
 */
export function axeAudit(page, { enhanced = false, without = [] } = {}) {
  const rules = Object.fromEntries([...STRUCTURE_RULES, NAME_RULE].map((r) => [r, { enabled: true }]));
  for (const r of without) rules[r] = { enabled: false };
  // the enhanced pass (a dark theme, text 200 %…) is the AAA contrast only, as it always was
  const runOnly = enhanced
    ? { type: 'rule', values: ['color-contrast-enhanced', ...STRUCTURE_RULES].filter((r) => !without.includes(r)) }
    : { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] };
  return new AxeBuilder({ page }).options({ runOnly, rules });
}

/** A violation that fails an audit: serious or critical, or one of STRUCTURE_RULES. */
export const axeKept = (v) => v.impact === 'serious' || v.impact === 'critical' || STRUCTURE_RULES.includes(v.id);

/** axe violations that fail an audit (axeAudit, axeKept): [{ id, targets }]. */
export async function seriousAxe(page) {
  const { violations } = await axeAudit(page).analyze();
  return violations.filter(axeKept).map((v) => ({ id: v.id, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
}

/**
 * #596: checks known to fail in one engine until their issue is fixed ([{ browser, issue, what }]).
 * `check(what, ok, msg)` passes any other check to `fail(msg)`; a known one is reported, not
 * failed, and said when it no longer fails (to be removed). `report()` prints them all.
 */
export function knownFailures(browser, known, fail) {
  const lines = [];
  return {
    check(what, ok, msg) {
      const k = known.find((x) => x.browser === browser && x.what === what);
      if (!k) return ok || fail(msg);
      lines.push(ok ? `${k.issue} n'arrive plus dans ${browser} (à retirer de la liste des échecs connus) : ${what}` : `échec connu ${k.issue} (${browser}) : ${msg}`);
    },
    report: () => lines.forEach((l) => console.log(l)),
  };
}

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Every route of the registry (src/router.ts): the five tabs, the simple view, each tool, meter
 * page, history page and settings page, and the first launch. Rooms (« piece-<id> ») come from
 * the data opened (roomRoutes). Shared by the sweep and the keyboard walk (#594).
 */
export function registryRoutes() {
  const src = readFileSync(join(WEB, 'src/router.ts'), 'utf8');
  const keys = (name) => {
    const block = new RegExp(`export const ${name} = \\{([\\s\\S]*?)\\} as const;`).exec(src);
    if (!block) throw new Error(`router.ts : ${name} introuvable`);
    return [...block[1].matchAll(/^\s*'?([\w-]+)'?\s*:/gm)].map((m) => m[1]);
  };
  const tabs = [...src.matchAll(/^\s*\['(\w+)', '[^']+'\],$/gm)].map((m) => m[1]);
  const simple = /SIMPLE_PAGES = new Set\(\[([^\]]+)\]\)/.exec(src)[1].match(/[\w-]+/g);
  return [
    ...new Set(tabs),
    ...simple,
    ...keys('TOOLS').map((k) => `outils-${k}`),
    ...keys('METER_PAGES').map((k) => `usages-${k}`),
    ...keys('HISTORY_PAGES').map((k) => `historique-${k}`),
    ...keys('COMFORT_PAGES').map((k) => `confort-${k}`), // #498
    'journee', // #771: « Ma journée », the last day of the data (« #journee-AAAA-MM-JJ »: one day)
    'parametres',
    ...keys('SETTINGS').map((k) => `parametres-${k}`),
    'bienvenue',
    'bienvenue-2',
    'bienvenue-3',
    'bienvenue-4',
  ];
}

/** Folders of web/dist/demo-fixtures (made-up data, python -m collector fixtures), generated when missing. */
export function dataFixtures() {
  const dir = join(WEB, 'dist/demo-fixtures');
  if (!existsSync(join(dir, 'sans-prix', 'meta.enc.json'))) {
    console.log('Fixtures absentes : python3 -m collector fixtures');
    execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', dir], { cwd: join(WEB, '..'), stdio: 'inherit' });
  }
  return readdirSync(dir).filter((n) => existsSync(join(dir, n, 'meta.enc.json')));
}

/** Rooms of the list (« piece-<id> ») of the data opened, in their order. */
export async function roomRoutes(page) {
  await goto(page, 'pieces');
  const hrefs = await page.$$eval('#view a[href^="#piece-"]', (as) => as.map((a) => a.getAttribute('href').slice(1)));
  return [...new Set(hrefs)];
}

/**
 * Serve a fixture folder (web/dist/demo-fixtures/<name>) where the app fetches data/, to open it
 * as real data (lock screen, passphrase « demo »): nothing is copied into dist/.
 */
export async function serveFixtureAsData(ctx, base, dir) {
  const prefix = `${new URL(base).pathname}data/`;
  await ctx.route(
    (url) => url.pathname.startsWith(prefix),
    (route) => {
      const file = join(dir, new URL(route.request().url()).pathname.slice(prefix.length));
      return file.startsWith(`${dir}/`) && existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
    },
  );
}

/** Every page of `ctx` starts with exactly these device settings ({ key: string }, app namespace). */
export async function seedStorage(ctx, storage) {
  await ctx.addInitScript(
    (entries) => {
      try {
        // the app's namespace (src/scope.ts): « intuis-history@<dépôt> » under a path, else « intuis-history »
        const dir = location.pathname.replace(/[^/]*$/, '').replace(/^\/+|\/+$/g, '');
        const prefix = dir ? `intuis-history@${dir}` : 'intuis-history';
        localStorage.clear();
        for (const [k, v] of entries) localStorage.setItem(`${prefix}:${k}`, v);
      } catch {
        /* storage blocked: defaults */
      }
    },
    Object.entries(storage),
  );
}

/** What a device of a fuller account keeps (made up): Shelly clamp names of 60 characters without a space. */
export const RICH_STORAGE = {
  shelly: JSON.stringify({
    names: { p4c0: 'Circuit_prises_cuisine_buanderie_et_cellier_du_sous-sol_nord', p4c1: 'Ballon_thermodynamique_garage_et_atelier_du_rez-de-chaussée' },
    roles: { p4c1: 'water' },
  }),
};

/** D99 (#692), #389: where a line is cut just before « ? », « % », a unit or « » », just after « « », or
 *  inside a number, in the visible text of the page. Overlapping cases count each (lookahead). */
export const cutLines = (page) =>
  page.evaluate(() => {
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const CUT = /(?=(?:\d[ \u00a0\u202f](?:(?:€|%|°C|kWh|kVA|W|m²|ppm|h|min)(?![\p{L}\d])|\d{3}(?!\d))|\S[ \u00a0\u202f][?!:;»%]|«[ \u00a0\u202f]\S))/gu;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement?.closest('#view, .tabs, .top') || n.parentElement.closest('code, pre, details:not([open]) > :not(summary)')) continue;
      for (const m of n.data.matchAll(CUT)) {
        const at = (i) => {
          const range = document.createRange();
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          return range.getBoundingClientRect();
        };
        const a = at(m.index);
        const b = at(m.index + 2);
        if (a.height && b.height && Math.abs(a.top - b.top) > a.height / 2) found.push(`« ${n.data.slice(Math.max(0, m.index - 10), m.index + 6)} »`);
      }
    }
    return found;
  });
