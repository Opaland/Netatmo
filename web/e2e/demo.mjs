// S-1.9: visual smoke test of the demo, every page, light and dark, mobile and desktop.
// #308 / #309: the new navigation (tabs, ⚙, sub-pages, Back, simple view) and the settings centre.
// S-7.6: axe-core audit of every view (fails on "serious" or "critical"), keyboard route.
// S-7.7: high contrast (7:1 checked by axe), forced colours, system text at 200 % in simple mode.
// S-7.8, S-7.11, S-7.12: pinned room, swipe, offline.
// Run after `npm run build`: node e2e/demo.mjs  (starts `vite preview` itself; port: E2E_PORT;
// E2E_BROWSER=webkit|chromium).
// #596: in WebKit (Playwright's, on Linux) everything runs, except two things measured as the
// tool's, not the app's (13/11/2026):
// - S-7.12 « the demo opens offline through its service worker »: WebKit's setOffline(true) also
//   blocks what the worker would answer (a fetch of a precached file: « Load failed »; the
//   navigation: « WebKit encountered an internal error »), while with the server stopped and the
//   network on, the same worker serves the page (200, fromServiceWorker). Chromium's setOffline
//   leaves the worker alone. The step is skipped in WebKit and says so; the lazy card offline
//   (no worker) runs.
// - forced colours: axe's « color-contrast » is left out in WebKit only. It measures the engine's
//   own system pair (Highlight #3484e4 under HighlightText white, 3.77:1), not a colour of the app;
//   forced colours is a Windows setting that Safari does not offer. The rest of that run (layout,
//   other axe rules, captures) runs.
// A check that fails in one engine is counted as a KNOWN failure with its issue (`known` below,
// printed, not failing the run). None now: #605 (a lazy card opened offline did not come back
// after « Réessayer » in WebKit) is fixed in src/lazy.ts.
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { chromium, devices, webkit } from 'playwright';
import { BROWSER, SHOT, capturesOut } from './captures.mjs';
import { axeAudit, axeKept, knownFailures } from './lib.mjs';
import { paintedTags, tagSizeFaults } from './etiquettes.mjs';
import { iconFaults, paintedIcons } from './icones.mjs';

const PORT = Number(process.env.E2E_PORT ?? 4179);
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
// A port that already answers belongs to another server: never test someone else's build.
const busy = await fetch(`http://localhost:${PORT}/`).then(
  () => true,
  () => false,
);
if (busy) {
  console.error(`E2E : le port ${PORT} est déjà utilisé, définir E2E_PORT.`);
  process.exit(1);
}
// vite itself (not npx): kill() must stop the server, not only a wrapper.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const base = `http://localhost:${PORT}/`;
// With --strictPort the server exits at once when the port is taken: never test someone else's build.
let serverExited = false;
server.on('exit', () => (serverExited = true));

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    if (serverExited) throw new Error(`port ${PORT} déjà utilisé (choisir E2E_PORT=…)`);
    try {
      if ((await fetch(base)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('preview server did not start');
}

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
/** #596: checks known to fail in one engine, until their issue is fixed (printed, not failing the run). */
const known = knownFailures(BROWSER, [], (msg) => errors.push(msg));

/** axe-core on the current page: WCAG A/AA (and AAA contrast when asked), serious and critical only. */
const t0 = Date.now();
const progress = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${s}`);

/**
 * #260: the view is drawn and every lazy card, document and chart it started has settled
 * (`#view[data-ready]`, set by src/ready.ts). Wait for it instead of a fixed delay, and before
 * checking that something is ABSENT (a lazy card that would come late must fail the test).
 */
const ready = (page, timeout = 30000) => page.waitForSelector('#view[data-ready]', { state: 'attached', timeout });
/** The next frame has been laid out (after a style change). */
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

async function audit(page, where, { enhanced = false, without = [] } = {}) {
  progress(`axe ${where}`);
  const { violations } = await axeAudit(page, { enhanced, without }).analyze();
  for (const v of violations.filter(axeKept)) {
    const nodes = v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')}${n.failureSummary ? ` (${n.failureSummary.split('\n').slice(1).join(' ').trim()})` : ''}`);
    errors.push(`${where} : axe ${v.impact} « ${v.id} » ${v.help} → ${nodes.join(' | ')}${v.nodes.length > 3 ? ` (+${v.nodes.length - 3})` : ''}`);
  }
}

/** #311: the amounts of the tiles (every page, components.ts tile()) stay on one line and inside their tile. */
const tileAmounts = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#view .kpis .kpi-value')].flatMap((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
      const tile = el.closest('.kpi').getBoundingClientRect();
      const box = range.getBoundingClientRect();
      const out = [];
      if (lines.size > 1) out.push(`« ${el.textContent} » sur ${lines.size} lignes`);
      if (box.right > tile.right + 1 || box.left < tile.left - 1) out.push(`« ${el.textContent} » sort de sa tuile`);
      return out;
    }),
  );

/**
 * #737: the page grid, measured on the painted boxes of the blocks of the view (cards, parts,
 * lists, alerts, period bar). `wide` (1280 px): each block spans the whole width or half of it
 * (6 of the 12 columns, gap included) against one edge, at least `pairs` rows hold two blocks side
 * by side (a list may stop at 48rem from the left edge: D163, #955), the grid has 12 tracks, and no segment button is wider than 200 px. Not wide (390 px):
 * one column, every block from edge to edge. Returns what is wrong.
 */
const gridFaults = (page, { wide, pairs = 0 }) =>
  page.evaluate(
    ({ wide, pairs }) => {
      const view = document.getElementById('view');
      const cs = getComputedStyle(view);
      const v = view.getBoundingClientRect();
      const L = v.left + parseFloat(cs.paddingLeft);
      const R = v.right - parseFloat(cs.paddingRight);
      const full = R - L;
      const gap = parseFloat(cs.columnGap) || 0;
      const half = (full - gap) / 2;
      const near = (a, b) => Math.abs(a - b) <= 1.5;
      const blocks = [...view.querySelectorAll(':scope > :is(section, .card, .part, .list, .periodbar)')]
        .filter((el) => !['absolute', 'fixed'].includes(getComputedStyle(el).position))
        .map((el) => ({ name: el.id || el.classList[0] || el.tagName.toLowerCase(), list: el.matches('.list, .todo'), r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0);
      const out = [];
      for (const { name, r, list } of blocks) {
        const edgeToEdge = near(r.left, L) && near(r.right, R);
        const onGrid = edgeToEdge || (near(r.width, half) && (near(r.left, L) || near(r.right, R))) || (list && near(r.width, 768) && near(r.left, L));
        if (wide ? !onGrid : !edgeToEdge) out.push(`${name} hors de la grille (x ${Math.round(r.left - L)}, largeur ${Math.round(r.width)} sur ${Math.round(full)})`);
      }
      if (wide) {
        const rows = new Set(blocks.filter((a) => blocks.some((b) => b !== a && near(a.r.top, b.r.top) && !near(a.r.left, b.r.left))).map((a) => Math.round(a.r.top)));
        if (rows.size < pairs) out.push(`${rows.size} rangée(s) de deux cartes côte à côte, ${pairs} attendue(s)`);
        const tracks = cs.gridTemplateColumns.split(' ').filter(Boolean).length;
        if (cs.display !== 'grid' || tracks !== 12) out.push(`grille de ${cs.display === 'grid' ? tracks : 0} colonnes, 12 attendues`);
        const wideSegs = [...view.querySelectorAll('.seg button')].map((b) => b.getBoundingClientRect().width).filter((w) => w > 200.5);
        if (wideSegs.length) out.push(`segment(s) de plus de 200 px : ${wideSegs.map(Math.round).join(', ')}`);
      }
      return out;
    },
    { wide, pairs },
  );

/**
 * #348: the header (name, data pill, ⚙) on one line when it fits; #397: when it does not (360 px
 * at 200 %, a long name), the name keeps its words on its own line(s) and the pill and ⚙ follow
 * together on the line below — never a name squeezed beside them. None leaves the screen and the
 * pill's text is not cut. Returns what is wrong, or ''.
 */
const headerLine = (page) =>
  page.evaluate(() => {
    const [name, pill, gear] = ['.top .home-name', '.top .tag-state', '.top .icon-btn'].map((s) => document.querySelector(s));
    if (!name || !pill || !gear) return 'en-tête incomplet';
    const [n, p, g] = [name, pill, gear].map((e) => e.getBoundingClientRect());
    const out = [];
    const overlap = (a, b) => a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const where = `(nom ${Math.round(n.top)}–${Math.round(n.bottom)}, pastille ${Math.round(p.top)}–${Math.round(p.bottom)}, ⚙ ${Math.round(g.top)}–${Math.round(g.bottom)})`;
    if (!overlap(p, g) || !(p.right <= g.left)) out.push(`pastille et ⚙ séparés ${where}`);
    else if (overlap(n, p) ? !(n.right <= p.left) : !(n.bottom <= p.top + 1)) out.push(`nom, pastille et ⚙ ne se suivent pas ${where}`);
    if (g.right > window.innerWidth + 1) out.push(`⚙ hors de l'écran (${Math.round(g.right)} px)`);
    if (pill.scrollWidth > pill.clientWidth + 1) out.push(`pastille coupée (« ${pill.innerText} »)`);
    if (!/\d/.test(pill.innerText)) out.push(`pastille sans date (« ${pill.innerText} »)`);
    return out.join(', ');
  });

async function openDemo(page) {
  await page.goto(base);
  await page.click('#demo');
  await page.waitForSelector('header.top', { timeout: 30000 });
}
/**
 * #308: open a page by its address: a click on its tab when it has one, else the address bar
 * (as a shared link or the Back button would). Waits for that page to be drawn and settled.
 */
async function go(page, key) {
  const tab = page.locator(`.tabs [data-view="${key}"]`);
  if (await tab.count()) await tab.click();
  else await page.evaluate((k) => (location.hash = `#${k}`), key);
  await page.waitForSelector(`#view[data-page="${key}"][data-ready]`, { state: 'attached', timeout: 30000 });
}

/**
 * #753: the analysis of the AI linked to the app. On the demo's example: « salle de bain » and « bureau »
 * are links PAINTED in the text (the element at the centre of the word's box is the link) that open
 * their room's page; the technical line (model, tokens, cost) is folded under « Détails »: the summary
 * is painted, the line is not until it is opened; the example has no vote, and « État des sources »
 * (État des données since #751, the issue says ⚙ Sources) does not invite to give one (D134). Leaves the
 * page on État des données.
 */
async function insightLinks(page) {
  const out = [];
  const paintedAt = (loc) =>
    loc.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
      const range = document.createRange();
      range.selectNodeContents(el);
      const box = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
      if (!box) return null;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return hit && (hit === el || el.contains(hit)) ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
    });
  await page.waitForSelector('#insight-card .md', { timeout: 15000 });
  for (const [word, room] of [['salle de bain', 'r-sdb'], ['bureau', 'r-bureau']]) {
    const link = page.locator('#insight-card .md a.link', { hasText: new RegExp(`^${word}$`, 'i') }).first();
    if (!(await link.count())) {
      out.push(`« ${word} » n'est pas un lien dans l'analyse IA (#753)`);
      continue;
    }
    const href = await link.getAttribute('href');
    if (href !== `#piece-${room}`) out.push(`le lien « ${word} » mène à ${href}, attendu #piece-${room}`);
    if (!(await paintedAt(link))) out.push(`le lien « ${word} » n'est pas peint (#753)`);
  }
  const details = page.locator('#insight-card details.insight-details');
  if ((await details.count()) !== 1) out.push('la ligne technique n’est pas sous « Détails » (#753)');
  else {
    if (await details.evaluate((d) => d.open)) out.push('« Détails » est déplié à l’ouverture (#753)');
    if (!(await paintedAt(details.locator('summary')))) out.push('« Détails » n’est pas peint (#753)');
    // a closed <details> keeps boxes for its content in Chromium (content-visibility): what is painted is asked
    if (await paintedAt(page.locator('#insight-card .insight-usage'))) out.push('la ligne technique est peinte sans ouvrir « Détails » (#753)');
    await details.locator('summary').click();
    if (!(await paintedAt(page.locator('#insight-card .insight-usage')))) out.push('la ligne technique n’est pas peinte une fois « Détails » ouvert (#753)');
  }
  if (await page.locator('#insight-card [data-insight-vote]').count()) out.push('la démo montre un vote sur l’exemple (#753, D134)');
  // the link opens the room's page (the address of the link, as a touch would follow it)
  const sdb = page.locator('#insight-card .md a.link[href="#piece-r-sdb"]').first();
  if (await sdb.count()) {
    await sdb.click();
    await page.waitForSelector('#view[data-page="piece-r-sdb"][data-ready]', { state: 'attached', timeout: 30000 }).catch(() => out.push('le lien « salle de bain » n’ouvre pas la page de la pièce (#753)'));
  }
  // the line of the votes lives in « État des sources », in État des données since #751
  await go(page, 'etat');
  const fold = page.locator('#sources-fold');
  if (!(await fold.count())) out.push('État des sources absent d’État des données (#753)');
  else if ((await fold.textContent()).includes('notez-la')) out.push('État des sources invite à noter une analyse que la démo ne laisse pas noter (#753, D134)');
  return out;
}

/**
 * #741 (WAI-ARIA APG « Radio Group », WCAG 4.1.2 and 2.1.1): the period control of Accueil is ONE
 * Tab stop, on the checked option; → checks the next option, moves the focus to it and changes
 * the period shown (its scope line); ← comes back; Fin and Début reach the ends, → wraps.
 */
async function radioGroupKeys(page, name) {
  const at = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      const inGroup = !!el?.closest('.periodbar [role=radiogroup]');
      return {
        inGroup,
        value: inGroup ? el.getAttribute('data-value') : null,
        checked: el?.getAttribute('aria-checked') === 'true',
        ring: !!el && getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) >= 2,
      };
    });
  const shown = () => page.$eval('.periodbar', (b) => ({ value: b.querySelector('[aria-checked=true]')?.getAttribute('data-value'), scope: b.querySelector('.scope')?.textContent ?? '' }));
  const values = await page.$$eval('.periodbar [role=radio]', (bs) => bs.map((b) => b.getAttribute('data-value')));
  // Tab from the start of the page until the focus has left the group: count its stops
  await page.evaluate(() => document.activeElement?.blur());
  let stops = 0;
  let first = null;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const f = await at();
    if (f.inGroup) {
      stops++;
      first ??= f;
    } else if (stops) break;
  }
  check(stops === 1, `${name}/clavier : le choix de la période compte ${stops} arrêts de Tab au lieu d'un seul (#741)`);
  check(first?.checked, `${name}/clavier : l'arrêt de Tab du choix de la période n'est pas l'option cochée (#741)`);
  if (!first) return;
  await page.keyboard.press('Shift+Tab');
  const before = await shown();
  const press = async (key, want, what) => {
    await page.keyboard.press(key);
    await ready(page);
    // the page is redrawn around the control: poll the final state, not the first frame
    let now;
    let f;
    for (let i = 0; i < 50; i++) {
      [now, f] = [await shown(), await at()];
      if (now.value === want && f.value === want) break;
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    }
    check(now.value === want, `${name}/clavier : ${key} ne coche pas « ${want} » (${what}) mais « ${now.value} » (#741)`);
    check(f.value === want && f.checked, `${name}/clavier : après ${key}, le focus n'est pas sur l'option cochée « ${want} » (#741)`);
    check(f.ring, `${name}/clavier : après ${key}, l'option cochée n'a pas d'anneau de focus (#739)`);
    return now;
  };
  const i0 = values.indexOf(before.value);
  const next = values[(i0 + 1) % values.length];
  const after = await press('ArrowRight', next, 'option suivante');
  check(after.scope !== before.scope, `${name}/clavier : → coche « ${next} » mais la période affichée ne change pas (« ${after.scope} ») (#741)`);
  await press('ArrowLeft', before.value, 'retour');
  await press('End', values.at(-1), 'dernière');
  await press('ArrowRight', values[0], 'bouclage');
  await press('Home', values[0], 'première');
  // back to the period of the start, for the following checks
  for (let i = 1; i <= i0; i++) await press('ArrowRight', values[i], 'retour à la période de départ');
}

/** Keyboard only: tabs, charts, ⚙ and a sub-page (title focused, Escape goes back) (S-7.6, #308). */
async function keyboard(page, name) {
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      const cs = el ? getComputedStyle(el) : null;
      return {
        view: el?.getAttribute('data-view') ?? null,
        id: el?.id ?? '',
        chart: !!el?.classList.contains('chart'),
        label: el?.getAttribute('aria-label') ?? '',
        outline: cs ? cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 : false,
      };
    });
  await go(page, 'accueil');
  await radioGroupKeys(page, name);
  await page.evaluate(() => document.activeElement?.blur());
  let f;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    f = await focused();
    if (f.view === 'historique') break;
  }
  check(f?.view === 'historique', `${name}/clavier : l'onglet « Historique » n'est pas atteignable au clavier`);
  check(f?.outline, `${name}/clavier : focus invisible sur l'onglet`);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.tabs [data-view=historique][aria-current=page]');
  await ready(page);
  check((await focused()).view === 'historique', `${name}/clavier : le focus quitte l'onglet ouvert`);
  let charts = 0;
  for (let i = 0; i < 120 && charts < 2; i++) {
    await page.keyboard.press('Tab');
    f = await focused();
    if (f.chart) {
      charts++;
      check(f.outline, `${name}/clavier : focus invisible sur un graphique`);
      check(/\d/.test(f.label) && f.label.length > 30, `${name}/clavier : graphique sans résumé (« ${f.label} »)`);
    }
  }
  check(charts >= 2, `${name}/clavier : graphiques non atteignables au clavier`);
  // ⚙ then a settings page: each sub-page puts the focus on its title
  await page.focus('.top [data-view=parametres]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#view[data-page=parametres][data-ready]', { state: 'attached' });
  check((await focused()).id === 'page-title', `${name}/clavier : le titre de Paramètres ne reçoit pas le focus`);
  await page.focus('#view a[href="#parametres-contrat"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#view[data-page=parametres-contrat][data-ready]', { state: 'attached' });
  check((await focused()).id === 'page-title', `${name}/clavier : le titre de « Contrat et prix » ne reçoit pas le focus`);
  // #256: typing a price then Tab goes on to the next field (the page is redrawn around it).
  if (await page.locator('[data-pmode=manual]').count()) {
    await page.check('[data-pmode=manual]');
    await ready(page);
    check(
      await page.evaluate(() => document.activeElement?.getAttribute('data-pmode') === 'manual'),
      `${name}/clavier : le focus est perdu après le choix du mode de prix`,
    );
  }
  const order = await page.locator('[data-price]').evaluateAll((els) => els.map((e) => e.getAttribute('data-price')));
  const priceBefore = await page.inputValue('[data-price=base]');
  await page.fill('[data-price=base]', '0.2516');
  await page.keyboard.press('Tab');
  await ready(page);
  const next = await page.evaluate(() => document.activeElement?.getAttribute('data-price') ?? document.activeElement?.tagName);
  check(next === order[1], `${name}/clavier : après un prix et Tab, le focus est sur « ${next} » au lieu de « ${order[1]} »`);
  check(/0[.,]2516/.test(await page.inputValue('[data-price=base]')), `${name}/clavier : le prix saisi n'est pas gardé`);
  // #889: a price typed says so (seen and announced), with a way back
  check(/Enregistré/.test((await page.locator('#price-saved').textContent().catch(() => '')) ?? ''), `${name} : aucun retour visible après la saisie d'un prix (#889)`);
  check(/Enregistré/.test((await page.textContent('#sr-status')) ?? ''), `${name} : la saisie d'un prix n'est pas annoncée (#889)`);
  if (await page.locator('#price-undo').count()) {
    await page.click('#price-undo');
    await ready(page);
    const back = await page.inputValue('[data-price=base]');
    check(back === priceBefore, `${name} : « Annuler » rend « ${back} » au lieu du prix d'avant, « ${priceBefore} » (#889)`);
    check(await page.evaluate(() => document.activeElement?.getAttribute('data-price') === 'base'), `${name} : le focus est perdu après « Annuler » (#889)`);
    check(/annulé/i.test((await page.textContent('#sr-status')) ?? ''), `${name} : l'annulation n'est pas annoncée (#889)`);
  } else check(false, `${name} : pas de « Annuler » après la saisie d'un prix (#889)`);
  // back to the official tariffs and no manual price, for the following checks
  await page.fill('[data-price=base]', '');
  await page.keyboard.press('Tab');
  await ready(page);
  if (await page.locator('[data-pmode=trve]').count()) {
    await page.check('[data-pmode=trve]');
    await ready(page);
  }
  // Escape on a sub-page (nothing open) goes back to its parent
  await page.focus('#page-title');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#view[data-page=parametres]', { state: 'attached', timeout: 5000 }).catch(() => errors.push(`${name}/clavier : Échap ne revient pas à Paramètres`));
  await ready(page);
}

/** Synthetic touch swipe (pointer events, as a finger would send them). */
async function swipe(page, selector, dx) {
  await page.evaluate(
    ({ selector, dx }) => {
      const el = document.querySelector(selector);
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const opts = (cx) => ({ bubbles: true, pointerType: 'touch', pointerId: 7, clientX: cx, clientY: y, isPrimary: true });
      el.dispatchEvent(new PointerEvent('pointerdown', opts(x)));
      el.dispatchEvent(new PointerEvent('pointerup', opts(x + dx)));
    },
    { selector, dx },
  );
  await ready(page);
}

let failed = false;

// S-8.9: every CSP violation (Trusted Types included) is recorded in the page and fails the run.
const recordViolations = () => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) =>
    window.__csp.push(`${e.violatedDirective} ${e.blockedURI || ''} ${(e.sample || '').slice(0, 60)}`.trim()),
  );
};
const checkViolations = async (page, where) => {
  for (const v of await page.evaluate(() => window.__csp ?? [])) errors.push(`${where}: violation CSP ${v}`);
};
try {
  await waitForServer();
  const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();
  for (const [name, opts] of [
    ['mobile-clair', { ...devices['iPhone 13'] }],
    ['mobile-sombre', { ...devices['Pixel 7'], colorScheme: 'dark' }],
    ['bureau', { viewport: { width: 1280, height: 900 } }],
    // smallest common Android width: only the tab bar and the comfort view (five tabs must fit)
    ['mobile-360', { viewport: { width: 360, height: 740 }, hasTouch: true }],
  ]) {
    const ctx = await browser.newContext({ ...opts, deviceScaleFactor: 1, acceptDownloads: true });
    await ctx.addInitScript(recordViolations);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
    await page.goto(base);
    await page.waitForSelector('#demo');
    await audit(page, `${name}/verrou`);
    await page.click('#demo');
    await page.waitForSelector('.kpi', { timeout: 30000 });
    for (const view of name === 'mobile-360' ? [] : ['accueil', 'pieces', 'historique', 'usages', 'outils', 'parametres']) {
      await go(page, view);
      if (view === 'usages') {
        // #301: maximum power with its load shedding per room (lazy module + room states, in « Voir les valeurs »),
        // over the 12 months (#736, D115: the tab opens on « Mois », whose 8 days of the demo hold no shedding)
        await page.click('[data-set=meter][data-value="12m"]');
        await ready(page);
        try {
          await page.waitForSelector('#offload-zone:not([hidden]) table', { state: 'attached', timeout: 15000 });
          if (!/Pic du compteur/.test(await page.locator('#offload-summary').textContent())) errors.push(`${name}/usages : délestage sans pic du compteur`);
          if (!/\d+ jours?/.test(await page.locator('#offload-line').innerText())) errors.push(`${name}/usages : phrase du délestage absente`);
        } catch (err) {
          errors.push(`${name}/usages : délestage par pièce non rendu (${err})`);
        }
        // Linky 30-min load curve (lazy module + lazy documents): « Journée type » and « Veille » pages
        try {
          await go(page, 'usages-journee');
          await page.waitForSelector('#curve-day-chart canvas', { timeout: 15000 });
          if ((await page.locator('#curve-card canvas').count()) < 1) errors.push(`${name}/usages : journée type incomplète`);
          // #568: the meter's total of the day, which counts, said under the day's curve
          const dayTotal = await page.locator('#curve-day-total').innerText();
          if (!/^Total du jour \(compteur\) : [\d\s,]+\skWh/.test(dayTotal)) errors.push(`${name}/usages : total du jour absent sous la courbe (${dayTotal})`);
          await go(page, 'usages-veille');
          const talon = await page.locator('#curve-talon').innerText();
          if (!/\d\s?kWh par an/.test(talon)) errors.push(`${name}/usages : veille absente (${talon})`);
        } catch (err) {
          errors.push(`${name}/usages : courbe de charge non rendue (${err})`);
        }
        // S-4.12 / S-1.17: other usages split into Shelly plugs, declared appliances, standby
        try {
          await go(page, 'usages-autres');
          await page.waitForSelector('#bd-parts .row', { timeout: 15000 });
          const text = await page.locator('#breakdown-card').innerText();
          for (const want of ['Réfrigérateur', 'Lave-linge', 'Veille', 'Non attribué', 'non exploitable sans hub', 'Compté :']) {
            if (!text.includes(want)) errors.push(`${name}/usages : décomposition sans « ${want} »`);
          }
          await page.fill('#bd-form [name=name]', 'Box internet');
          await page.fill('#bd-form [name=watts]', '12');
          await page.fill('#bd-form [name=hours]', '24');
          await page.click('#bd-form button[type=submit]');
          await page.waitForSelector('[data-bd-remove]', { timeout: 5000 });
          if (!(await page.locator('#breakdown-card').innerText()).includes('Box internet'))
            errors.push(`${name}/usages : poste saisi absent de la décomposition`);
          await page.click('[data-bd-remove]');
        } catch (err) {
          errors.push(`${name}/usages : carte « Autres usages en détail » non rendue (${err})`);
        }
        await go(page, 'usages');
      }
      if (view === 'historique') {
        // S-3.7: indoor − outdoor signature (lazy module), on its sub-page since #386
        await go(page, 'historique-froid');
        try {
          await page.waitForSelector('#indoor-sig-chart canvas', { timeout: 15000 });
        } catch (err) {
          errors.push(`${name}/historique: signature intérieur − extérieur non rendue (${err})`);
        }
        // S-13.3: open windows as a possible explanation of the unusual days
        await go(page, 'historique-jours');
        try {
          await page.waitForFunction(() => {
            const t = document.querySelector('#unusual-card')?.textContent ?? '';
            return t.includes('Explication possible') && !document.querySelector('#unusual-card td:last-child')?.textContent?.includes('…');
          }, null, { timeout: 15000 });
        } catch (err) {
          errors.push(`${name}/historique: explication des jours inhabituels absente (${err})`);
        }
        // #117: the sun of the day, cited for a day under the expected heating only, as a hypothesis
        const rows = await page.locator('#unusual-card tbody tr').evaluateAll((trs) => trs.map((tr) => [tr.querySelector('.delta')?.classList.contains('down') ?? false, tr.lastElementChild?.textContent ?? '']));
        const sunny = rows.filter(([, t]) => t.includes('journée ensoleillée'));
        if (!sunny.length) errors.push(`${name}/historique: aucun jour inhabituel n’a l’ensoleillement pour explication (#117)`);
        if (sunny.some(([down]) => !down)) errors.push(`${name}/historique: ensoleillement cité pour un jour au-dessus de l’attendu (#117)`);
        await go(page, 'historique');
      }
      const charts = await page.locator('.chart canvas').count();
      // #884: the chart of the Accueil is the thread of days, plain HTML (no canvas)
      const thread = view === 'accueil' ? await page.locator('#thread-card .thread-bars span').count() : 0;
      if (!charts && !thread && !['outils', 'parametres'].includes(view)) errors.push(`${name}/${view}: aucun graphique rendu`);
      // Tooltip (ECharts) shown then hidden: goes through the Trusted Types policy.
      if (charts && !opts.isMobile) {
        const canvas = page.locator('.chart canvas').first();
        const { width, height } = (await canvas.boundingBox()) ?? { width: 0, height: 0 };
        await canvas.hover({ position: { x: width * 0.6, y: height * 0.6 } });
        // the tooltip goes through the Trusted Types policy; the chart of the Historique is the one
        // sure to show one there (#884: the Accueil has no canvas chart any more)
        const tip = await page.waitForSelector('.tt', { state: 'attached', timeout: view === 'historique' ? 5000 : 1000 }).catch(() => null);
        if (view === 'historique' && !tip) errors.push(`${name}/${view}: infobulle ECharts absente`);
        await page.mouse.move(0, 0);
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      const cut = await tileAmounts(page);
      check(!cut.length, `${name}/${view} : montant de tuile coupé → ${cut.join(', ')}`);
      // #737: at 1280 px the same 12-column grid on these four pages (D136: which cards take 6);
      // on the iPhone (390 px), one column as before
      const GRID_PAIRS = { accueil: 2, historique: 1, pieces: 0, usages: 1 };
      if (view in GRID_PAIRS && (name === 'bureau' || name === 'mobile-clair')) {
        const grid = await gridFaults(page, { wide: name === 'bureau', pairs: GRID_PAIRS[view] });
        check(!grid.length, `${name}/${view} : grille → ${grid.join(' ; ')}`);
      }
      await checkViolations(page, `${name}/${view}`);
      await page.screenshot({ path: `${OUT}/${SHOT}${name}-${view}.png`, fullPage: true });
      await audit(page, `${name}/${view}`);
    }
    if (name !== 'mobile-360') {
      // the tools moved out of Comparer and Analyse (#308), each on its own page of Outils
      await go(page, 'outils');
      await page.click('#view a[href="#outils-voiture"]');
      await page.waitForSelector('#view[data-page=outils-voiture]', { state: 'attached' });
      // S-2.14: EV charging simulator (lazy module), costs per offer and peaks on the Linky curve
      try {
        await page.waitForSelector('#ev-card #ev-result table', { timeout: 15000 });
        await page.waitForSelector('#ev-peak h3', { timeout: 15000 });
        const ev = await page.locator('#ev-card').innerText();
        if (!/Avec la voiture/.test(ev) || !/demi-heure/.test(ev) || !/Comment c'est calculé/.test(ev)) errors.push(`${name}/outils-voiture: simulation de recharge incomplète`);
      } catch (err) {
        errors.push(`${name}/outils-voiture: simulation de recharge non rendue (${err})`);
      }
      // S-2.15: heat pump estimate (lazy module)
      await go(page, 'outils-pac');
      try {
        await page.waitForSelector('#hp-card #hp-result table', { timeout: 15000 });
        const hp = await page.locator('#hp-card').innerText();
        if (!/pas une étude thermique/.test(hp) || !/France Rénov/.test(hp)) errors.push(`${name}/outils-pac: carte PAC sans avertissement ni lien France Rénov'`);
        await page.selectOption('#hp-mode', 'curve');
        await page.waitForFunction(() => /COP saisonnier/.test(document.querySelector('#hp-result')?.innerText ?? ''));
        await page.selectOption('#hp-mode', 'scop');
      } catch (err) {
        errors.push(`${name}/outils-pac: estimation pompe à chaleur non rendue (${err})`);
      }
      // S-13.4: absences confirmed by the setpoint mode; S-13.6: contactor of the water heater
      await go(page, 'historique-calendrier'); // #754 (D117): the absences live in Historique
      try {
        await page.waitForSelector('#absence-card', { timeout: 15000 });
        if (!(await page.locator('#absence-card').textContent()).includes('confirmée par le mode de consigne')) errors.push(`${name}/historique-calendrier: absence confirmée par le mode de consigne absente`);
      } catch (err) {
        errors.push(`${name}/historique-calendrier: absences confirmées non rendues (${err})`);
      }
      await go(page, 'chauffe-eau');
      await page.waitForSelector('#contactor-line:not([hidden])', { timeout: 15000 }).catch((err) => errors.push(`${name}/chauffe-eau: contacteur non rendu (${err})`));
      await go(page, 'outils-analyse');
      if (!(await page.locator('#insight-card .insight-usage').count())) errors.push(`${name}/outils-analyse: carte IA (S-5.8) non rendue`);
      for (const e of await insightLinks(page)) errors.push(`${name}/outils-analyse: ${e}`);
      // S-1.10: lost days rebuilt apart, on demand (lazy module), in État des données (header pill)
      await page.click('.top .tag-state');
      await page.waitForSelector('#view[data-page=etat][data-ready]', { state: 'attached' });
      // #318 / #336: the quality report, year by year, with the causes (demo: 26 days lost at Intuis in 2024)
      try {
        await page.waitForSelector('#quality-years .year-verdict', { state: 'attached', timeout: 15000 });
        // #387: the detail is folded under one line per subject; reading the page is opening it
        await page.click('#quality-years > summary');
        await page.click('#quality-sources [data-source=heating] > summary');
        const years = await page.locator('#quality-years').innerText();
        if (!/2024/.test(years) || !/Trou de 26 jours|trou de 26 jours/.test(years) || !/Intuis n'a rien renvoyé/.test(years)) errors.push(`${name}/etat: bilan 2024 sans le trou de 26 jours ni sa cause`);
        if (!/Récupérable \?/.test(await page.locator('#quality-sources').innerText())) errors.push(`${name}/etat: « récupérable ? » absent`);
      } catch (err) {
        errors.push(`${name}/etat: bilan qualité non rendu (${err})`);
      }
      try {
        // #387: no form in this reading page (the Shelly clamps are named in ⚙ Sources de données)
        if (await page.locator('#view [data-shelly-name], #view [data-shelly-role]').count()) errors.push(`${name}/etat: formulaire des pinces Shelly dans une page de lecture`);
        await page.click('#quality > summary');
        await page.check('[data-recon]');
        await page.waitForSelector('#recon-chart canvas', { timeout: 15000 });
        if (!(await page.getByText('Jours suspects').count())) errors.push(`${name}/etat: jours suspects absents`);
      } catch (err) {
        errors.push(`${name}/etat: reconstitution non rendue (${err})`);
      }
      await ready(page);
      await page.screenshot({ path: `${OUT}/${SHOT}${name}-etat.png`, fullPage: true });
      await audit(page, `${name}/etat`);
    }
    if (name === 'bureau') {
      try {
        // S-9.6: « volets fermés » card (lazy module) in Historique (#754: the journals left Outils)
        await go(page, 'historique-volets');
        await page.waitForSelector('#shutters-card', { timeout: 10000 });
        // S-12.2 (v1.5): the household view is opt-in; real per-room figures by default, the
        // switch of ⚙ Affichage merges the bedrooms (display only: same total), detail on demand until the lock
        const picker = async () => (await go(page, 'pieces'), page.locator('.rooms-panel').textContent());
        // #892: every amount of the Accueil's tiles (the month tile fell from 26 € to 22 €: an offline
        // bedroom took the whole group out of the month)
        const total = async () => (await go(page, 'accueil'), (await page.locator('.home-tiles .kpi-value').allTextContents()).join(' | '));
        const display = () => go(page, 'parametres-affichage');
        if (!(await picker()).includes('Chambre parentale') || (await picker()).includes('Chambres')) errors.push('vue foyer : active par défaut (doit être désactivée)');
        const before = await total();
        await display();
        await page.check('[data-toggle=household]');
        await ready(page);
        if (!(await picker()).includes('Chambres') || (await picker()).includes('Chambre parentale')) errors.push('vue foyer : chambres non regroupées');
        if ((await total()) !== before) errors.push(`vue foyer : total changé par le regroupement (${before} → ${await total()})`);
        await display();
        await page.click('[data-household=reveal]');
        if (!(await picker()).includes('Chambre parentale')) errors.push('vue foyer : détail non affiché');
        await display();
        await page.click('[data-household=hide]');
        await ready(page);
        await page.uncheck('[data-toggle=household]');
        if (!(await picker()).includes('Chambre parentale')) errors.push('vue foyer : désactivation sans effet');
        await page.screenshot({ path: `${OUT}/${SHOT}${name}-pieces.png`, fullPage: true });
        // S-8.14: « Cadre juridique » from ⚙ À propos (lazy module)
        await go(page, 'parametres-apropos');
        await page.click('#legal-open');
        await page.waitForSelector('#legal-card .legal-list', { timeout: 10000 });
        await page.screenshot({ path: `${OUT}/${SHOT}${name}-juridique.png`, fullPage: true });
      } catch (err) {
        errors.push(`${name}: vue foyer / volets / cadre juridique (${err})`);
      }
    }
    // S-11 / S-3.8: Air et confort (lazy chunk). #498 (D29): the page is a summary (the verdicts) and a
    // list of sub-pages; bedroom detail on a deliberate gesture, other threshold.
    await go(page, 'pieces');
    await page.click('#view a[href="#confort"]');
    await page.waitForSelector('#comfort-summary .verdict', { timeout: 15000 });
    await ready(page);
    {
      const summary = await page.locator('#comfort-summary').innerText();
      for (const want of ['Humidité · Cave', 'CO₂ de la nuit · Salon', 'Froid · hiver']) if (!summary.includes(want)) errors.push(`${name}/confort: synthèse sans « ${want} »`);
      if (/Chambre enfants/.test(summary)) errors.push(`${name}/confort: la synthèse montre le CO₂ d'une chambre sans le geste`);
      if (!/masqué par défaut/.test(summary)) errors.push(`${name}/confort: la synthèse ne dit pas qu'une chambre est masquée`);
      const links = await page.$$eval('#comfort-more a.row', (as) => as.map((a) => a.getAttribute('href')));
      const wanted = ['co2', 'humidite', 'froid', 'fenetres', 'niveau-inferieur', 'sondes', 'capteurs', 'pression'].map((k) => `#confort-${k}`);
      if (links.join() !== wanted.join()) errors.push(`${name}/confort: « Pour aller plus loin » liste ${links.join(', ')}`);
      // nothing of the former single page is drawn on the summary
      if (await page.locator('#view canvas, #view table').count()) errors.push(`${name}/confort: un graphique ou un tableau reste sur la synthèse`);
    }
    await page.click('#comfort-more a[href="#confort-froid"]');
    await page.waitForSelector('#cold-chart canvas', { timeout: 15000 });
    await page.selectOption('select[data-comfort=threshold]', '18');
    await page.waitForFunction(() => !document.querySelector('#view td.num')?.closest('table')?.textContent?.includes('…'), null, { timeout: 15000 });
    await ready(page);
    if (!(await page.locator('#cold-chart canvas').count())) errors.push(`${name}/confort: graphique cold-chart absent`);
    if (!(await page.getByText(/Heures sous 18,0\s°C/).count())) errors.push(`${name}/confort: seuil 18 °C non appliqué`);
    await go(page, 'confort-co2');
    await page.click('[data-comfort=show-bedrooms]');
    await page.waitForSelector('#co2-0 canvas');
    await ready(page);
    if ((await page.locator('#view [id^="co2-"] canvas').count()) < 2) errors.push(`${name}/confort: le geste n'affiche pas le CO₂ des chambres`);
    for (const [route, id] of [['confort-humidite', 'cellar-0'], ['confort-sondes', 'probe-0']]) {
      await go(page, route);
      await page.waitForSelector(`#${id} canvas`, { timeout: 15000 }).catch(() => errors.push(`${name}/confort: graphique ${id} absent`));
    }
    // the gesture holds on the summary too, until the next lock
    await go(page, 'confort');
    await page.waitForSelector('#comfort-summary .verdict', { timeout: 15000 });
    if (!/CO₂ de la nuit · Chambre enfants/.test(await page.locator('#comfort-summary').innerText())) errors.push(`${name}/confort: après le geste, la synthèse ne dit rien de la chambre`);
    // E13 (S-13.3): open windows per room (lazy document), signature without the window days
    try {
      await go(page, 'confort-fenetres');
      await page.waitForSelector('#windows-chart canvas', { timeout: 15000 });
      if (!(await page.getByText('Pourquoi cette pièce était froide ?').count())) errors.push(`${name}/confort: question « pièce froide » absente`);
      await page.check('[data-windows=exclude]');
      await page.waitForSelector('#windows-signature', { timeout: 5000 });
      if (!/jours? exclus?/.test(await page.locator('#windows-signature').innerText())) errors.push(`${name}/confort: signature sans les jours fenêtre ouverte absente`);
    } catch (err) {
      errors.push(`${name}/confort: carte « Fenêtres ouvertes » non rendue (${err})`);
    }
    // S-1.18: Home Assistant import, agreement between the window contact and open_window
    try {
      await go(page, 'confort-capteurs');
      await page.waitForSelector('#ha-card table', { timeout: 15000 });
      const ha = await page.locator('#ha-card').innerText();
      for (const want of ['Fenêtre bureau', 'prise_frigo', 'Accord sur']) if (!ha.includes(want)) errors.push(`${name}/confort: Home Assistant sans « ${want} »`);
      await page.selectOption('select[data-ha-room]', '');
      await page.waitForFunction(() => document.querySelector('#ha-card')?.textContent?.includes('Choisissez la pièce'), null, { timeout: 5000 });
      await page.selectOption('select[data-ha-room]', 'r-bureau');
      await page.waitForFunction(() => document.querySelector('#ha-card')?.textContent?.includes('Accord sur'), null, { timeout: 5000 });
    } catch (err) {
      errors.push(`${name}/confort: carte Home Assistant non rendue (${err})`);
    }
    await go(page, 'confort');
    const overflow = await page.evaluate(() => {
      const t = document.querySelector('.tabs');
      return t ? t.scrollWidth > t.clientWidth + 1 : false;
    });
    if (overflow) errors.push(`${name}: barre d'onglets plus large que l'écran`);
    await page.screenshot({ path: `${OUT}/${SHOT}${name}-confort.png`, fullPage: true });
    await go(page, 'confort-froid');
    await page.selectOption('select[data-comfort=threshold]', '19');
    await ready(page);
    // #308: the back arrow of a sub-page returns to its parent (#498: the summary, then the tab)
    await page.click('.subhead .back');
    await page.waitForSelector('#view[data-page=confort]', { state: 'attached', timeout: 5000 }).catch(() => errors.push(`${name}: la flèche retour d'une page d'Air et confort ne revient pas à sa synthèse`));
    await ready(page);
    await page.click('.subhead .back');
    await page.waitForSelector('#view[data-page=pieces]', { state: 'attached', timeout: 5000 }).catch(() => errors.push(`${name}: la flèche retour d'Air et confort ne revient pas à Pièces`));

    await go(page, 'outils');
    await page.click('#view a[href="#rapport"]');
    await page.waitForSelector('.report');
    // S-6.3: offer comparator and maximum power in the annual report (lazy module)
    try {
      await page.waitForSelector('#report-offers table', { timeout: 15000 });
      await page.waitForSelector('#report-pmax table', { timeout: 15000 });
    } catch (err) {
      errors.push(`${name}/rapport: comparateur ou pic de puissance absent (${err})`);
    }
    await page.screenshot({ path: `${OUT}/${SHOT}${name}-report.png`, fullPage: true });
    // S-5.9: a canned question answered by code (Outils → Questions types)
    await go(page, 'outils-questions');
    await page.click('[data-question=normal]');
    await page.waitForSelector('.question-answer li', { timeout: 5000 });
    // S-13.3: « pourquoi cette pièce était froide ? » (room states loaded on demand)
    await page.click('[data-question=cold]');
    try {
      await page.waitForFunction(() => /sous 19\s°C/.test(document.querySelector('.question-answer')?.textContent ?? ''), null, { timeout: 10000 });
    } catch (err) {
      errors.push(`${name}/rapport: question « pièce froide » sans réponse (${err})`);
    }
    await page.click('[data-question=normal]');
    await page.waitForSelector('.question-answer li', { timeout: 5000 });
    await page.screenshot({ path: `${OUT}/${SHOT}${name}-questions.png`, fullPage: true });
    await go(page, 'rapport');
    // S-6.4: anonymised report, without any room or home name of the demo
    const roomNames = await page.locator('#report-waterfall ~ .table-wrap').first().locator('tbody td:first-child').allInnerTexts();
    const homeName = (await page.locator('.top .home-name').innerText()).replace(/\s*démo$/i, '').trim();
    if (roomNames.length < 2) errors.push(`${name}/rapport: tableau des pièces introuvable`);
    await page.click('#report-anon');
    await page.waitForSelector('.anon-report #anon-chart canvas', { timeout: 15000 });
    const anon = await page.locator('.anon-report').innerText();
    for (const secret of [homeName, ...roomNames.filter((n) => !/^chauffe-eau$/i.test(n.trim()))]) {
      if (anon.includes(secret)) errors.push(`${name}/anonymisé: « ${secret} » apparaît`);
    }
    if (!/Pièce A/.test(anon) || !/Période/.test(anon)) errors.push(`${name}/anonymisé: pseudonymes ou période absents`);
    await page.screenshot({ path: `${OUT}/${SHOT}${name}-report-anonymise.png`, fullPage: true });
    await audit(page, `${name}/rapport`);
    // S-9.7: long export, generated in the page (Outils → Exporter mes données)
    if (name === 'bureau') {
      await go(page, 'outils-exports');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export-long=csv]')]);
      const head = readFileSync(await dl.path(), 'utf8').split('\n')[0];
      if (head !== 'date,source,entity,metric,value,unit') errors.push(`export long : en-tête inattendu (${head})`);
      if (!/^energie-long-v1-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename())) errors.push(`export long : nom ${dl.suggestedFilename()}`);
      await audit(page, `${name}/outils-exports`);
    }
    // #309: the settings centre, one page per subject
    for (const p of ['contrat', 'logement', 'sources', 'objectifs', 'affichage', 'foyer', 'securite', 'apropos']) {
      await go(page, `parametres-${p}`);
      await audit(page, `${name}/parametres-${p}`);
      if (name === 'bureau' || p === 'contrat') await page.screenshot({ path: `${OUT}/${SHOT}${name}-parametres-${p}.png`, fullPage: true });
    }
    // S-12.6 tenant mode (⚙ Foyer), S-12.5 prolonged cold alert (⚙ Objectifs) (lazy cards)
    try {
      await go(page, 'parametres-objectifs');
      await page.waitForSelector('#cold-card [data-cold-room]', { timeout: 15000 });
      await page.locator('#cold-card [data-cold-room]').first().check();
      await page.waitForSelector('#cold-card td:text-is("Pièce A")', { timeout: 5000 });
      if (!/pas un dispositif de sécurité/.test(await page.locator('#cold-card').innerText())) errors.push(`${name}/objectifs: avertissement « pas un dispositif de sécurité » absent`);
      await go(page, 'parametres-foyer');
      await page.waitForSelector('#tenant-card #tenant-on', { timeout: 15000 });
    } catch (err) {
      errors.push(`${name}/parametres: cartes locataire ou alerte froid non rendues (${err})`);
    }
    // v1.5: state of the devices (station battery, gateway, Intuis contract), in État des données
    // since #751; the Shelly clamps are named in ⚙ Sources de données; the Linky peak in Usages
    try {
      await go(page, 'etat');
      await page.waitForSelector('#devices-card:not([hidden])', { state: 'attached', timeout: 15000 });
      await page.click('#devices-fold > summary');
      const text = await page.locator('#devices-card').innerText();
      for (const want of [/Pile faible/, /Intuis indique/, /Redémarrée 1 fois/]) if (!want.test(text)) errors.push(`${name}/etat: état des appareils sans ${want}`);
      await go(page, 'parametres-sources');
      await page.waitForSelector('#plug-names-card [data-shelly-role]', { timeout: 15000 });
    } catch (err) {
      errors.push(`${name}/sources: « État des appareils » ou noms des pinces non rendus (${err})`);
    }
    await page.screenshot({ path: `${OUT}/${SHOT}${name}-settings.png`, fullPage: true }); // S-7.14: inventaire
    // S-12.3: invite a member of the household: a QR code of the address, never the passphrase
    try {
      await go(page, 'parametres-foyer');
      await page.click('#invite-open');
      await page.waitForSelector('#invite-card svg.qr', { timeout: 10000 });
      const invite = await page.locator('#invite-card').innerText();
      if (!invite.includes(`${base}#installer`)) errors.push(`${name}/invitation: adresse attendue absente`);
      if (/phrase de passe\s*:\s*\S|demo\b/.test(invite.replace(base, ''))) errors.push(`${name}/invitation: la phrase de passe semble affichée`);
      if (name === 'bureau') {
        await audit(page, `${name}/invitation`);
        await page.screenshot({ path: `${OUT}/${SHOT}${name}-invitation.png`, fullPage: true });
      }
    } catch (err) {
      errors.push(`${name}/invitation: QR code non rendu (${err})`);
    }
    if (name === 'bureau') {
      // S-12.6: tenant mode hides the comparator and the Usages tab, costs at the average price, lease report
      await go(page, 'parametres-foyer');
      await page.check('#tenant-on');
      await page.waitForSelector('#tenant-price');
      await page.fill('#tenant-price', '0.25');
      await page.locator('#tenant-price').blur();
      await ready(page);
      await page.fill('#tenant-from', '2024-07-01');
      await page.locator('#tenant-from').blur();
      await ready(page);
      if (await page.locator('.tabs [data-view=usages]').count()) errors.push('locataire : onglet Usages encore affiché');
      await go(page, 'outils');
      if (!/Mode locataire/.test(await page.locator('#view').innerText())) errors.push("locataire : ligne d'explication absente dans Outils");
      if (await page.locator('#view a[href="#outils-offres"], #view a[href="#outils-voiture"]').count()) errors.push('locataire : comparateur ou recharge encore proposés');
      await go(page, 'outils-offres');
      if (await page.locator('#offers-chart').count()) errors.push('locataire : comparateur encore affiché');
      if (!(await page.locator('.tenant-note').count())) errors.push("locataire : phrase d'explication absente du comparateur");
      await audit(page, 'locataire/outils-offres');
      await page.evaluate(() => (location.hash = '#usages'));
      await page.waitForSelector('#view[data-page=outils][data-ready]', { state: 'attached' }).catch(() => errors.push('locataire : l’adresse #usages ne mène pas à Outils'));
      await go(page, 'accueil');
      if (await page.locator('#linky-chart, #curve-card').count()) errors.push('locataire : cartes Linky encore affichées');
      if (!/€/.test(await page.locator('.kpis').innerText())) errors.push('locataire : coûts absents malgré le prix moyen');
      await go(page, 'rapport');
      await page.click('#report-anon');
      await page.waitForSelector('.anon-report #anon-chart canvas', { timeout: 15000 });
      const lease = await page.locator('.anon-report').innerText();
      if (!/période du bail/i.test(lease) || !/1er juillet 2024/.test(lease)) errors.push('locataire : le rapport anonymisé ne couvre pas le bail');
      await page.screenshot({ path: `${OUT}/${SHOT}${name}-locataire-rapport.png`, fullPage: true });
      await audit(page, 'locataire/rapport');
      await go(page, 'parametres-foyer');
      await page.waitForSelector('#tenant-on');
      await page.uncheck('#tenant-on');
      await ready(page);
    }

    if (name === 'bureau') await keyboard(page, name);

    if (name === 'mobile-clair') {
      // S-7.11: swipe on the header changes the period (Accueil), on the tab bar the tab.
      await go(page, 'accueil');
      const period = () => page.$eval('.periodbar [aria-checked=true]', (b) => b.dataset.value);
      const before = await period();
      await swipe(page, '.top .title', 120);
      const older = await period();
      check(older !== before, `${name}/glisser : la période ne change pas (${before})`);
      await swipe(page, '.top .title', -120);
      check((await period()) === before, `${name}/glisser : retour impossible à la période ${before}`);
      // #348: the same gesture on the other screens with one period (Usages, Historique)
      await go(page, 'usages');
      const meter = () => page.$eval('.periodbar [aria-checked=true]', (b) => b.dataset.value);
      const m0 = await meter();
      // #736 (D115): the Usages tab opens on « Mois » like the Accueil, the first period: the next one first
      await swipe(page, '.top .title', 120);
      check((await meter()) !== m0, `${name}/glisser : la période d’Usages ne change pas (${m0})`);
      await swipe(page, '.top .title', -120);
      check((await meter()) === m0, `${name}/glisser : retour impossible à la période ${m0} d’Usages`);
      await go(page, 'historique');
      const hist = () => page.$eval('#explore-card [data-period-bar]', (b) => b.dataset.period);
      const h0 = await hist();
      await swipe(page, '.top .title', 120);
      check((await hist()) !== h0, `${name}/glisser : la période de l'Historique ne change pas (${h0})`);
      check(/Période/.test(await page.textContent('#sr-status')), `${name}/glisser : période de l'Historique non annoncée`);
      await swipe(page, '.top .title', -120);
      check((await hist()) === h0, `${name}/glisser : retour impossible à la période ${h0} de l'Historique`);
      await go(page, 'accueil');
      await swipe(page, '.tabs', -120);
      check(await page.locator('.tabs [data-view=pieces][aria-current=page]').count(), `${name}/glisser : l'onglet ne change pas`);
      check(/Pièces/.test(await page.textContent('#sr-status')), `${name}/glisser : changement non annoncé`);

      // S-7.8 + S-7.7 + #316: pinned room in the simple view, its 3 tabs, system text at 200 %, nothing cut.
      await go(page, 'parametres-affichage');
      const room = await page.$eval('select[data-pin] option:nth-child(2)', (o) => o.value);
      await page.selectOption('select[data-pin]', room);
      await ready(page);
      await page.check('[data-toggle=simple]');
      await ready(page);
      await go(page, 'accueil');
      await page.waitForSelector('body.simple-nav');
      check((await page.locator('.tabs a').count()) === 3, `${name}/vue simple : barre de 3 onglets attendue`);
      // #316: the pinned room comes right after the verdict of the month
      check((await page.locator('#view .proche-room').count()) === 1, `${name}/épingle : pièce épinglée absente du mode simple`);
      // S-7.13: plain language and glossary terms, read aloud when touched.
      check(/vous consommez/.test(await page.textContent('.proche-strong')), `${name}/FALC : verdict non réécrit`);
      check(!/N-1/.test(await page.textContent('#view')), `${name}/FALC : sigle N-1 en mode simple`);
      await page.click('.glossary [data-term=dju]');
      check(await page.locator('.glossary [data-term=dju][aria-expanded=true] + .term-def:visible').count(), `${name}/FALC : définition non affichée`);
      check(/degrés-jours/.test(await page.textContent('#sr-status')), `${name}/FALC : définition non annoncée`);
      await audit(page, `${name}/vue-simple`);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await nextFrame(page);
      const cut = await page.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth}px > ${window.innerWidth}px`);
        for (const el of document.querySelectorAll('.top *, .tabs *, #view .card, #view .card *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('details:not([open]) > :not(summary)') || el.matches('.sr-only, .skip:not(:focus)')) continue;
          if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && cs.overflowX !== 'visible') out.push(el.className || el.tagName);
          const r = el.getBoundingClientRect();
          if (r.width && r.right > window.innerWidth + 1) out.push(`${el.className || el.tagName} déborde (${Math.round(r.right)}px)`);
        }
        return out;
      });
      check(!cut.length, `${name}/texte 200 % : texte tronqué ou débordant → ${cut.slice(0, 5).join(', ')}`);
      await page.screenshot({ path: `${OUT}/${SHOT}${name}-simple-200.png`, fullPage: true });
      // « Ma pièce » opens the pinned room; « Voir plus de détails » leaves the simple view after a confirmation
      await page.click('.tabs a:nth-child(2)');
      await page.waitForSelector(`#view[data-page="piece-${room}"][data-ready]`, { state: 'attached' }).catch(() => errors.push(`${name}/vue simple : « Ma pièce » n'ouvre pas la pièce épinglée`));
      await go(page, 'accueil');
      await page.click('[data-simple-exit=ask]');
      check((await page.locator('.tabs a').count()) === 3, `${name}/vue simple : quittée sans confirmation`);
      await page.click('[data-simple-exit=yes]');
      await page.waitForFunction(() => document.querySelectorAll('.tabs a').length === 5, null, { timeout: 5000 }).catch(() => errors.push(`${name}/vue simple : « Voir plus de détails » ne la quitte pas`));
      await ready(page);
    }
    await checkViolations(page, `${name}/rapport+parametres`);
    if (name === 'bureau') {
      // S-12.3: the invited member lands on the lock screen with the installation help open
      await page.goto('about:blank');
      await page.goto(`${base}#installer`);
      await page.waitForSelector('#install-help[open]', { timeout: 10000 }).catch(() => errors.push('invitation : aide d\'installation non ouverte'));
      const help = await page.locator('#install-help').innerText();
      if (!/iPhone/.test(help) || !/Android/.test(help)) errors.push('invitation : aide iPhone / Android absente');
      await audit(page, `${name}/verrou-invitation`);
    }
    await ctx.close();
  }

  // #732: one label component: on six screens, every label painted has the same height (n lines:
  // n times the line) and the same radius — the « démo » of the header, « rédigée par l'IA », the
  // comfort of the rooms, a row's state on two lines, « et si ? », « foyer », « partagé ».
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`étiquettes: ${e.message}`));
    await openDemo(page);
    const measured = [];
    for (const view of ['accueil', 'pieces', 'outils', 'parametres-contrat', 'parametres-sources', 'parametres-logement']) {
      progress(`étiquettes : ${view}`);
      await go(page, view);
      measured.push({ where: view, tags: await paintedTags(page) });
    }
    const count = measured.reduce((n, m) => n + m.tags.length, 0);
    check(count >= 20 && measured.every((m) => m.tags.length), `étiquettes : ${count} mesurées, un écran sans étiquette (${measured.map((m) => `${m.where} ${m.tags.length}`).join(', ')})`);
    const bad = tagSizeFaults(measured);
    check(!bad.length, `étiquettes : ${bad.slice(0, 6).join(' ; ')}`);
    await ctx.close();
  }

  // #733: one set of icons, the sprite of src/icons.ts: every icon of nine screens (folds open) is
  // drawn from the sprite, painted, hidden from assistive tech and labelled by text next to it; the
  // icons the old emoji and glyphs stood for are there; no emoji nor icon glyph is left in the text.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`icônes: ${e.message}`));
    await openDemo(page);
    const measured = [];
    const glyphs = [];
    for (const view of ['accueil', 'pieces', 'historique', 'usages', 'outils', 'confort', 'etat', 'parametres-sources', 'parametres-contrat']) {
      progress(`icônes : ${view}`);
      await go(page, view);
      // the folds, not the room picker: a menu over the page (z-index above the tab bar), that covers
      // what lies under it while open, and holds no icon
      await page.evaluate(() => document.querySelectorAll('#view details:not([open]):not(.rooms-picker)').forEach((d) => (d.open = true)));
      await nextFrame(page);
      await ready(page);
      measured.push({ where: view, icons: await paintedIcons(page) });
      const text = await page.evaluate(() => document.body.innerText);
      for (const m of text.matchAll(/\p{Emoji_Presentation}|\uFE0F|[⚙⚠✓✔✕✖▲▼▸▾○☀⇄⌁]/gu)) glyphs.push(`${view} : « ${m[0]} »`);
    }
    const names = new Set(measured.flatMap((m) => m.icons.map((i) => i.name)));
    // (the vote of the analysis, thumb-up / thumb-down, needs a month's analysis: not in the demo)
    for (const want of ['settings', 'battery', 'power', 'check', 'warning', 'info', 'bang'])
      check(names.has(want), `icônes : « ${want} » peinte nulle part (${[...names].join(', ')})`);
    check(names.has('up') || names.has('down'), `icônes : aucune flèche de comparaison peinte (${[...names].join(', ')})`);
    const content = measured.flatMap((m) => m.icons.filter((i) => !/^(accueil|pieces|historique|usages|outils|settings|back|piece|aide)$/.test(i.name)));
    check(content.length >= 20, `icônes : ${content.length} icône(s) de contenu peintes sur neuf écrans, 20 au moins attendues`);
    const bad = iconFaults(measured);
    check(!bad.length, `icônes : ${bad.slice(0, 6).join(' ; ')}${bad.length > 6 ? ` (+${bad.length - 6})` : ''}`);
    check(!glyphs.length, `icônes : émoji ou glyphe dans le texte, ${glyphs.slice(0, 6).join(' ; ')}`);
    await ctx.close();
  }

  // #319: 360 px phone, system text at 200 %, normal mode: no horizontal page scroll, segments
  // wrap, nothing sticks out of the screen, and axe still passes (WCAG 1.4.4, 1.4.10).
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`360-200: ${e.message}`));
    await openDemo(page);
    // #348: at 100 % too, the header holds on one line with the long pill (« Données du … »)
    for (const view of ['accueil', 'usages', 'historique']) {
      await go(page, view);
      const bad = await headerLine(page);
      check(!bad, `360 px/${view} : en-tête ${bad}`);
    }
    check(/Données du/.test(await page.locator('.top .tag-state').innerText()), '360 px : la pastille longue « Données du … » n’est plus affichée à 100 %');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    for (const view of ['accueil', 'pieces', 'piece-r-bureau', 'historique', 'usages', 'outils', 'confort', 'etat', 'parametres', 'parametres-contrat', 'parametres-affichage']) {
      progress(`360 px, texte 200 % : ${view}`);
      await go(page, view);
      await nextFrame(page);
      const out = await page.evaluate(() => {
        const found = [];
        if (document.documentElement.scrollWidth > window.innerWidth + 1) found.push(`page ${document.documentElement.scrollWidth}px > ${window.innerWidth}px`);
        for (const el of document.querySelectorAll('#view .seg, #view .seg button, #view .controls, #view .card-head, #view .kpi, #view .chip, #view .verdict, #view .share-legend, #view .list .row, .top > *, .tabs a, .tabs a span, .subhead')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || el.closest('details:not([open])') || el.closest('[hidden]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width && r.right > window.innerWidth + 1) found.push(`${el.className || el.tagName} déborde (${Math.round(r.right)} px)`);
          if (el.matches('.seg button, .tabs a span') && el.scrollWidth > el.clientWidth + 1) found.push(`« ${el.textContent} » coupé`);
          // #308: each tab keeps a 44 px target
          if (el.matches('.tabs a') && (r.height < 44 || r.width < 44)) found.push(`onglet « ${el.textContent} » trop petit (${Math.round(r.width)} × ${Math.round(r.height)} px)`);
        }
        // #389 (WCAG 1.4.4): the label of the current tab grows with the text (26 px at 200 %)
        const tab = document.querySelector('.tabs a[aria-current=page] span');
        if (tab && parseFloat(getComputedStyle(tab).fontSize) < 20) found.push(`libellé de l’onglet actif à ${getComputedStyle(tab).fontSize}`);
        // #389: no number left at the end of a line without its unit (« −16 / % », « 19,9 / °C »)
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.parentElement?.closest('#view, .tabs, .top') || n.parentElement.closest('details:not([open]) > :not(summary)')) continue;
          for (const m of n.data.matchAll(/\d[  ](?:€|%|°C|kWh)/g)) {
            const at = (i) => {
              const range = document.createRange();
              range.setStart(n, i);
              range.setEnd(n, i + 1);
              return range.getBoundingClientRect();
            };
            const a = at(m.index);
            const b = at(m.index + 2);
            if (a.height && b.height && Math.abs(a.top - b.top) > a.height / 2) found.push(`unité coupée de son nombre : « ${n.data.slice(Math.max(0, m.index - 10), m.index + 5)} »`);
          }
        }
        // #389: no label cut by an ellipsis (a select shows its whole option once opened)
        for (const el of document.querySelectorAll('#view *, .tabs *, .top *')) {
          if (el.matches('select') || getComputedStyle(el).textOverflow !== 'ellipsis') continue;
          if (el.scrollWidth > el.clientWidth + 1) found.push(`« ${el.textContent} » tronqué par des points de suspension`);
        }
        return found;
      });
      check(!out.length, `360 px, texte 200 %/${view} : ${out.slice(0, 5).join(', ')}`);
      const cut = await tileAmounts(page);
      check(!cut.length, `360 px, texte 200 %/${view} : montant de tuile coupé → ${cut.join(', ')}`);
      // #348: the header keeps one line, the pill down to its dot and date
      const bad = await headerLine(page);
      check(!bad, `360 px, texte 200 %/${view} : en-tête ${bad}`);
      // #348: « hiver contre hiver » uses the shared tiles (amount on one line, checked just above)
      if (view === 'historique') check((await page.locator('#cmp-card .kpis.season-tiles .kpi .kpi-value').count()) === 2, '360 px, texte 200 %/historique : tuiles « hiver contre hiver » absentes');
      await page.screenshot({ path: `${OUT}/${SHOT}mobile360-texte200-${view}.png`, fullPage: true });
      if (['accueil', 'historique', 'outils', 'parametres-contrat'].includes(view)) await audit(page, `360 px, texte 200 %/${view}`);
    }
    await ctx.close();
  }

  // #747 (WCAG 1.4.4): text at 200 %, in the widest font (DejaVu Sans, A6), the five labels of the
  // tab bar are painted (not only the current one), none sticks out of the screen or covers
  // another, and the bar, taller, still leaves the end of the page above it.
  for (const width of [360, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 780 }, deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${width}-200 onglets: ${e.message}`));
    await openDemo(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    for (const view of ['accueil', 'historique', 'outils']) {
      progress(`${width} px, texte 200 % : barre d’onglets sur ${view}`);
      await go(page, view);
      let out = [];
      // the final state, not a photo taken while the layout settles (AGENTS.md § 4)
      for (let i = 0; i < 20; i++) {
        await nextFrame(page);
        out = await page.evaluate(() => {
          const found = [];
          const tabs = [...document.querySelectorAll('.tabs a')];
          if (tabs.length !== 5) found.push(`${tabs.length} onglets au lieu de 5`);
          const boxes = tabs.map((a) => a.getBoundingClientRect());
          tabs.forEach((a, i) => {
            const label = a.getAttribute('aria-label');
            const span = a.querySelector('span');
            const r = boxes[i];
            if (r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.bottom > window.innerHeight + 0.5) found.push(`« ${label} » sort de l’écran`);
            // painted: each line of the label is the topmost thing at its centre (innerText alone
            // would not do: it gives the textContent of an element that is not rendered)
            const range = document.createRange();
            if (span) range.selectNodeContents(span);
            const lines = span ? [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0) : [];
            if (!lines.length) return found.push(`« ${label} » sans libellé (icône seule)`);
            if (span.scrollWidth > span.clientWidth + 1) found.push(`« ${label} » déborde de son onglet`);
            for (const q of lines) {
              const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
              if (!hit || !span.contains(hit)) found.push(`« ${label} » n’est pas peint (${hit ? hit.tagName.toLowerCase() + (hit.className ? '.' + hit.className : '') : 'rien'} par-dessus)`);
            }
            for (let j = 0; j < i; j++) {
              const o = boxes[j];
              if (r.left < o.right - 0.5 && o.left < r.right - 0.5 && r.top < o.bottom - 0.5 && o.top < r.bottom - 0.5) found.push(`« ${label} » recouvre « ${tabs[j].getAttribute('aria-label')} »`);
            }
          });
          return found;
        });
        if (!out.length) break;
      }
      check(!out.length, `${width} px, texte 200 %/${view} : barre d’onglets → ${[...new Set(out)].slice(0, 5).join(', ')}`);
      // the end of the page scrolls above the bar: its last painted line is not under it
      const hidden = await page.evaluate(async () => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const bar = document.querySelector('.tabs').getBoundingClientRect();
        const view = document.getElementById('view');
        let last = null;
        for (const el of view.querySelectorAll('*')) {
          const r = el.getBoundingClientRect();
          if (r.height && r.width && getComputedStyle(el).visibility !== 'hidden' && (!last || r.bottom > last.bottom)) last = r;
        }
        return last && last.bottom > bar.top + 0.5 ? `${Math.round(last.bottom - bar.top)} px du bas de la page sous la barre (${Math.round(bar.height)} px de haut)` : '';
      });
      check(!hidden, `${width} px, texte 200 %/${view} : ${hidden}`);
    }
    await page.screenshot({ path: `${OUT}/${SHOT}mobile${width}-texte200-onglets.png` });
    await ctx.close();
  }

  // #736 (D115, proposée, à confirmer): ONE filter bar per screen with a period, the same default
  // (« Mois », « 12 mois » on Historique), at 390 px: its checked period is painted, it holds at
  // most two rows of painted controls, and the secondary filters of Historique are folded (not
  // painted) until « Filtres » is opened, and stay open across the redraw a choice causes.
  {
    const DEFAULTS = { accueil: 'month', pieces: 'month', usages: 'month', historique: '12m' };
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`390 barre de filtres: ${e.message}`));
    await openDemo(page);
    /** What the filter bar of the page paints: its screen, checked period, rows of controls… */
    const measure = () =>
      page.evaluate(() => {
        const painted = (el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit && (el === hit || el.contains(hit) || (hit.tagName === 'LABEL' && hit.contains(el)));
        };
        const bars = [...document.querySelectorAll('#view [data-period-bar]')];
        const groups = [...document.querySelectorAll('#view [role=radiogroup][aria-label="Période"]')];
        const bar = bars[0];
        if (!bar) return { bars: 0, groups: groups.length };
        bar.scrollIntoView({ block: 'center' });
        const checked = bar.querySelector('.seg [aria-checked=true]');
        const range = document.createRange();
        if (checked) range.selectNodeContents(checked);
        const lines = checked ? [...range.getClientRects()].filter((q) => q.width && q.height) : [];
        const labelPainted = lines.length > 0 && lines.every((q) => checked.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)));
        const controls = [...bar.querySelectorAll('button, select, summary, input, a')].filter(painted);
        const tops = [];
        for (const c of controls) {
          const t = c.getBoundingClientRect().top;
          if (!tops.some((x) => Math.abs(x - t) < 8)) tops.push(t);
        }
        const gran = [...bar.querySelectorAll('[data-set=gran]')];
        return {
          bars: bars.length,
          groups: groups.length,
          inBar: groups.every((g) => bar.contains(g)),
          screen: bar.dataset.periodBar,
          value: checked?.dataset.value ?? null,
          labelPainted,
          rows: tops.length,
          gran: gran.length,
          granPainted: gran.filter(painted).length,
          width: document.documentElement.scrollWidth,
        };
      });
    const room = async () => {
      await go(page, 'pieces');
      await page.locator('#view a[data-room-link]').first().click();
      await page.waitForSelector('#view[data-page^="piece-"][data-ready]', { state: 'attached', timeout: 30000 });
    };
    for (const [where, screen, open] of [
      ['accueil', 'accueil'],
      ['pieces', 'pieces'],
      ['une pièce', 'pieces', room],
      ['usages', 'usages'],
      ['usages-veille', 'usages'],
      ['historique', 'historique'],
    ]) {
      progress(`390 px : barre de filtres sur ${where}`);
      if (open) await open();
      else await go(page, where);
      let m = await measure();
      for (let i = 0; i < 20 && m.bars === 1 && !m.labelPainted; i++) {
        await nextFrame(page);
        m = await measure();
      }
      check(m.bars === 1 && m.groups === 1 && m.inBar, `390 px/${where} : ${m.bars} barre(s) de filtres et ${m.groups} commande(s) de période (une seule attendue, dans la barre)`);
      if (m.bars !== 1) continue;
      check(m.screen === screen, `390 px/${where} : barre de l’écran « ${m.screen} », attendu « ${screen} »`);
      check(m.value === DEFAULTS[screen], `390 px/${where} : période par défaut « ${m.value} », attendu « ${DEFAULTS[screen]} » (D115)`);
      check(m.labelPainted, `390 px/${where} : la période choisie n’est pas peinte`);
      check(m.rows >= 1 && m.rows <= 2, `390 px/${where} : ${m.rows} rangées de commandes peintes dans la barre (2 au plus)`);
      check(m.width <= 390, `390 px/${where} : la page défile de côté (${m.width} px)`);
      if (screen !== 'historique') continue;
      check(m.gran > 0 && m.granPainted === 0, `390 px/historique : la granularité est peinte sans ouvrir « Filtres » (${m.granPainted}/${m.gran})`);
      await page.click('#view [data-period-bar] details.filters-more > summary');
      const opened = await measure();
      check(opened.granPainted === opened.gran && opened.gran > 0, `390 px/historique : « Filtres » ouvert, granularité non peinte (${opened.granPainted}/${opened.gran})`);
      // a choice outside the fold (the period: the focus goes back to it, not into the fold, which
      // Chromium would open by itself) redraws the card: the fold stays as it was left
      await page.click('#view [data-period-bar] [data-set=period][data-value=all]');
      await ready(page);
      const after = await measure();
      check(after.value === 'all' && after.granPainted === after.gran && after.gran > 0, `390 px/historique : « Filtres » refermé par le choix de la période (${after.granPainted}/${after.gran})`);
      await page.click('#view [data-period-bar] [data-set=period][data-value="12m"]');
      await ready(page);
    }
    await ctx.close();
  }

  // S-7.7: high contrast (axe checks the enhanced 7:1 ratio) and forced colours, light and dark.
  for (const [name, opts] of [
    ['contraste-clair', { viewport: { width: 1280, height: 900 }, contrast: 'more' }],
    ['contraste-sombre', { ...devices['Pixel 7'], colorScheme: 'dark', contrast: 'more' }],
    ['couleurs-forcees', { viewport: { width: 1280, height: 900 }, forcedColors: 'active' }],
  ]) {
    const ctx = await browser.newContext({ ...opts, deviceScaleFactor: 1 });
    await ctx.addInitScript(recordViolations);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await openDemo(page);
    // S-7.8: pinned room in simple mode under Trusted Types (insertAdjacentHTML path).
    await go(page, 'parametres-affichage');
    await page.selectOption('select[data-pin]', { index: 1 });
    await ready(page);
    await page.check('[data-toggle=simple]');
    await ready(page);
    await go(page, 'accueil');
    await page.waitForSelector('#view .proche-room');
    // #596: in WebKit, forced colours paint the engine's system pair (3.77:1): see the header
    const axeOpts = { enhanced: name !== 'couleurs-forcees', without: name === 'couleurs-forcees' && BROWSER === 'webkit' ? ['color-contrast'] : [] };
    await audit(page, `${name}/vue-simple`, axeOpts);
    await go(page, 'parametres-affichage');
    await page.uncheck('[data-toggle=simple]');
    await ready(page);
    await checkViolations(page, `${name}/épingle`);
    for (const view of ['accueil', 'historique', 'outils', 'parametres', 'parametres-contrat']) {
      await go(page, view);
      await page.screenshot({ path: `${OUT}/${SHOT}${name}-${view}.png`, fullPage: true });
      await audit(page, `${name}/${view}`, axeOpts);
    }
    // S-7.14: captures of the other pages for the design inventory (7:1 audited on the pages above).
    for (const view of ['pieces', 'usages', 'confort']) {
      await go(page, view);
      await page.screenshot({ path: `${OUT}/${SHOT}${name}-${view}.png`, fullPage: true });
    }
    await ctx.close();
  }

  // S-7.12: once visited, the demo opens offline, with a banner instead of errors.
  // #596: not in WebKit, whose setOffline blocks the service worker too (see the header).
  if (BROWSER === 'webkit') progress('hors ligne par le service worker : non lancé dans WebKit (setOffline y bloque aussi le service worker, en-tête du script)');
  else {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`hors-ligne: ${e.message}`));
    await page.goto(base);
    progress('hors ligne : installation du service worker');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((r) => {
          navigator.serviceWorker.addEventListener('controllerchange', r, { once: true });
          setTimeout(r, 10000);
        });
      }
    });
    await openDemo(page); // through the service worker: files are cached
    await go(page, 'usages-journee');
    await page.waitForSelector('#hour-grid canvas', { timeout: 20000 });
    await ctx.setOffline(true);
    progress('hors ligne : ouverture de la démo');
    await openDemo(page).catch(async (e) => {
      throw new Error(`hors-ligne : la démo ne s'ouvre pas (${(await page.textContent('#app'))?.slice(0, 200)}) ${e.message.split('\n')[0]}`);
    });
    // The banner is filled once the cache has been read: wait for the filled banner (one read could catch a fresh, empty one), and
    // report the last text seen if it never comes.
    const banner = await page
      .waitForFunction(
        () => {
          const el = document.getElementById('net-status');
          const text = el && !el.hidden ? el.textContent ?? '' : '';
          return /Hors ligne/.test(text) && /profil horaire compris/.test(text) ? text : false;
        },
        null,
        { timeout: 10000, polling: 50 },
      )
      .then((h) => h.jsonValue())
      .catch(async () => (await page.textContent('#net-status')) ?? '');
    check(/Hors ligne/.test(banner) && /profil horaire compris/.test(banner), `hors-ligne : bandeau inattendu « ${banner} »`);
    // #664 (D97): a new view keeps the same banner, filled: no blink, and a live region that is not
    // recreated has nothing to announce again. Read right after the render, before any wait.
    await page.evaluate(() => (window.__banner = document.getElementById('net-status')));
    const kept = await page.evaluate(
      () =>
        new Promise((done) => {
          const read = () => {
            const el = document.getElementById('net-status');
            done({ same: el === window.__banner, hidden: el?.hidden, text: el?.textContent ?? '' });
          };
          addEventListener('hashchange', () => queueMicrotask(read), { once: true });
          location.hash = '#historique';
        }),
    );
    check(kept.same && !kept.hidden && /Hors ligne/.test(kept.text), `hors-ligne : bandeau recréé au changement de vue (${JSON.stringify(kept)})`);
    await go(page, 'usages-journee');
    await page.waitForSelector('#hour-grid canvas', { timeout: 20000 }).catch(() => errors.push('hors-ligne : profil horaire absent'));
    await page.screenshot({ path: `${OUT}/${SHOT}hors-ligne-compteur.png`, fullPage: true });
    await ctx.close();
  }
  // v1.5 life cycle (#247, #255, #232): household view toggled while the Synthèse cards load,
  // no hourly file downloaded again by the toggle, then lock and reopen: everything is drawn again.
  {
    progress('cycle de vie : vue foyer pendant le chargement, verrouillage, réouverture');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx.addInitScript(recordViolations);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`cycle de vie: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`cycle de vie: ${m.text()}`));
    let hourlyRequests = 0;
    page.on('request', (r) => /\.hourly\.enc\.json$/.test(r.url()) && hourlyRequests++);
    try {
      await openDemo(page);
      await page.evaluate(() => (location.hash = '#usages-journee'));
      await page.waitForSelector('#curve-zone');
      // at once, before the load curve and the hourly data arrive (#247)
      await page.evaluate(() => (location.hash = '#parametres-affichage'));
      await page.check('[data-toggle=household]');
      await go(page, 'usages-journee');
      await page.waitForSelector('#curve-day-chart canvas', { timeout: 20000 });
      await page.waitForSelector('#hour-grid canvas', { timeout: 20000 });
      await go(page, 'usages-veille');
      const talon = await page.locator('#curve-talon').innerText();
      check(/\d\s?kWh/.test(talon), `cycle de vie : veille absente après la bascule (${talon})`);
      await go(page, 'usages-autres');
      await page.waitForSelector('#bd-parts .row', { timeout: 20000 });
      await go(page, 'usages-journee');
      await ready(page); // offline prefetch (idle callback) included
      const before = hourlyRequests;
      for (let i = 0; i < 2; i++) {
        await go(page, 'parametres-affichage');
        await page.click('[data-toggle=household]');
        await go(page, 'usages-journee');
        await page.waitForSelector('#hour-grid canvas', { timeout: 20000 });
      }
      await ready(page);
      check(hourlyRequests === before, `cycle de vie : la bascule de la vue foyer a retéléchargé ${hourlyRequests - before} fichier(s) horaire(s) (#255)`);
      // lock (« Quitter la démo »), then reopen: the views draw again from a clean slate
      await go(page, 'parametres');
      await page.click('#lock');
      await page.waitForSelector('#demo', { timeout: 10000 });
      check(!(await page.locator('header.top').count()), 'cycle de vie : l’appli reste affichée après le verrouillage');
      await page.click('#demo');
      await page.waitForSelector('header.top', { timeout: 30000 });
      await go(page, 'usages-journee');
      await page.waitForSelector('#curve-day-chart canvas', { timeout: 20000 }).catch(() => errors.push('cycle de vie : courbe de charge absente après réouverture'));
      await page.waitForSelector('#hour-grid canvas', { timeout: 20000 }).catch(() => errors.push('cycle de vie : profil horaire absent après réouverture'));
      await go(page, 'confort');
      await page.waitForSelector('#comfort-summary .verdict', { timeout: 20000 }).catch(() => errors.push('cycle de vie : vue Confort absente après réouverture'));
      await go(page, 'confort-froid');
      await page.waitForSelector('#cold-chart canvas', { timeout: 20000 }).catch(() => errors.push('cycle de vie : « Heures sous le seuil » absente après réouverture'));
      await checkViolations(page, 'cycle de vie');
    } catch (err) {
      errors.push(`cycle de vie : ${err}`);
    }
    await ctx.close();
  }
  // #937: « ResizeObserver loop completed with undelivered notifications » made the life cycle
  // above fail once in twenty in WebKit. WebKit runs the microtasks left pending when a callback
  // of a resize observer returns, inside the loop that delivers the observations: a load settled
  // just then re-rendered the page there, and the new tab bar, observed in the loop, was skipped.
  // That moment is held here instead of waited for (docs/APPRENTISSAGES.md A13): the page's
  // ResizeObserver is wrapped so that the test runs code of its own right after a callback
  // returns, in both engines. Twice: the page is rendered again there (the failure of the CI),
  // then elements that are watched are resized there. Seen red on `main` in both engines.
  {
    progress('observateurs : la page rendue, puis redimensionnée, au retour d’un observateur de taille (#937)');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => {
      window.__resizeLoops = [];
      window.addEventListener('error', (e) => /ResizeObserver loop/.test(e.message) && window.__resizeLoops.push(e.message));
      const Native = window.ResizeObserver;
      window.ResizeObserver = class extends Native {
        constructor(callback) {
          super((entries, observer) => {
            callback(entries, observer);
            const then = window.__afterResizeCallback;
            window.__afterResizeCallback = null;
            then?.();
          });
        }
      };
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`observateurs: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`observateurs: ${m.text()}`));
    const twoFrames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const loops = () => page.evaluate(() => window.__resizeLoops.length);
    try {
      await openDemo(page);
      await go(page, 'parametres-affichage');
      // 1. a render right after a callback: the household view toggled there, as the load that
      // settled did. The toggle is clicked twice (here, then in the page), and ends as it began.
      const before = await page.isChecked('[data-toggle=household]');
      await page.evaluate(() => {
        window.__afterResizeCallback = () => {
          const bar = document.querySelector('.tabs');
          document.querySelector('[data-toggle=household]').click();
          window.__renderedInLoop = document.querySelector('.tabs') !== bar;
        };
      });
      await page.click('[data-toggle=household]');
      await page.waitForFunction(() => window.__renderedInLoop !== undefined, null, { timeout: 10000 });
      await ready(page);
      await twoFrames();
      check(await page.evaluate(() => window.__renderedInLoop), 'observateurs : la bascule n’a pas rendu la page au retour de l’observateur (le test ne prouve rien)');
      check((await page.isChecked('[data-toggle=household]')) === before, 'observateurs : la vue foyer n’est pas revenue à son état après deux bascules');
      check((await loops()) === 0, 'observateurs : une observation sautée quand la page est rendue au retour d’un observateur (#937)');
      // 2. watched elements resized right after a callback: the tab bar and a chart, when the
      // window narrows. Nothing is skipped, and the height kept free under the page follows the
      // bar's new height (a change made while nothing is observed is not lost).
      await go(page, 'usages-journee');
      await page.waitForSelector('#curve-day-chart canvas', { timeout: 20000 });
      await page.waitForSelector('#curve-typical canvas', { timeout: 20000 });
      await ready(page);
      await twoFrames();
      await page.evaluate(() => {
        window.__afterResizeCallback = () => {
          document.querySelector('.tabs').style.height = '71px';
          document.querySelector('#curve-typical').style.height = '333px';
          window.__resizedInLoop = true;
        };
      });
      await page.setViewportSize({ width: 900, height: 900 }); // narrower than the page's content at 1 280 px
      await page.waitForFunction(() => window.__resizedInLoop === true, null, { timeout: 10000 });
      await twoFrames();
      await twoFrames();
      check((await loops()) === 0, 'observateurs : une observation sautée quand un élément suivi est redimensionné au retour d’un observateur (#937)');
      const kept = await page.evaluate(() => [
        document.documentElement.style.getPropertyValue('--tabbar-h'),
        Math.round(document.querySelector('.tabs').getBoundingClientRect().height),
        document.querySelector('#curve-typical canvas').getBoundingClientRect().height,
      ]);
      check(kept[0] === '71px' && kept[1] === 71, `observateurs : la hauteur gardée sous la page (${kept[0]}) ne suit pas la barre d’onglets (${kept[1]} px)`);
      check(kept[2] === 333, `observateurs : le graphique (${kept[2]} px) n’a pas suivi son élément (333 px)`);
    } catch (err) {
      errors.push(`observateurs : ${err}`);
    }
    await ctx.close();
  }
  // #249: a lazy card that cannot load offline says so and offers to try again (never vanishes).
  // Twice: in the browser of the run, the message is read and audited (axe, CSP); in a browser of
  // its own and without the audit, « Réessayer » once online must bring the card back (#605).
  // WebKit keeps a module's failed load for the whole process (not only the page) until the file
  // is fetched again or the entry drops out of its memory cache: axe running offline, or an earlier
  // context, let it drop and hid the defect (green locally, red in CI, PR #612).
  for (const audited of [true, false]) {
    progress(`carte différée hors ligne${audited ? ' : message et audit' : ' : « Réessayer »'}`);
    const solo = audited ? null : await (BROWSER === 'webkit' ? webkit : chromium).launch();
    const ctx = await (solo ?? browser).newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx.addInitScript(recordViolations);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`carte hors ligne: ${e.message}`));
    try {
      await openDemo(page);
      await go(page, 'accueil');
      await page.waitForSelector('.kpi');
      // #555: Outils is itself a lazy view, warmed when the browser is idle. Load it first (online,
      // without the shutters card), so that offline only the card's own module is missing: otherwise
      // the whole page says « indisponible » or the card, depending on whether the warm-up ran.
      await go(page, 'outils-pac');
      await ctx.setOffline(true);
      await page.evaluate(() => (location.hash = '#historique-volets'));
      const failed = page.locator('#shutters-zone .lazy-failed');
      await failed.waitFor({ timeout: 15000 });
      const text = await failed.innerText();
      check(/indisponible hors connexion/.test(text) && /Réessayer/.test(text), `carte hors ligne : message inattendu « ${text} »`);
      if (audited) {
        await audit(page, 'carte-hors-ligne');
        await checkViolations(page, 'carte hors ligne');
      } else {
        await ctx.setOffline(false);
        // (#308: Historique › Volets loads no document that would redraw the page when the network comes
        // back: the « Réessayer » button itself sees that the module failed offline.) #605: it fetches
        // the failed files again, tries in place, and reloads only when that fails again (Chromium
        // keeps the failure in the page until a reload; the demo is then opened again). Seen red in
        // WebKit before the fix, and with an in-place try alone (no fetch).
        await page.waitForSelector('#shutters-zone [data-lazy-retry]', { timeout: 15000 });
        await page.click('#shutters-zone [data-lazy-retry]');
        await page.waitForSelector('#shutters-card, #demo', { timeout: 15000 }).catch(() => {});
        if (await page.locator('#demo').count()) {
          await openDemo(page);
          await go(page, 'historique-volets');
        }
        const back = await page.waitForSelector('#shutters-card', { timeout: 15000 }).then(() => true, () => false);
        known.check('carte-revient', back, `carte hors ligne : la carte ne revient pas par « Réessayer » (${(await page.locator('#shutters-zone').innerText().catch(() => '?')).slice(0, 120)})`);
      }
    } catch (err) {
      errors.push(`carte hors ligne : ${err}`);
    }
    await ctx.close();
    await solo?.close();
  }
  // #579: a view loaded on demand says it is coming to a screen reader (role="status" in a zone
  // aria-busy), and the zone is no longer busy once drawn. The module of « Hiver contre hiver » is
  // held back (warm-up included) until the wait has been read.
  {
    progress('attente annoncée');
    const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`attente annoncée : ${e.message}`));
    let release = () => {};
    const held = new Promise((r) => (release = r));
    await ctx.route(/\/assets\/compare-[\w-]+\.js$/, async (r) => {
      await held;
      await r.continue();
    });
    try {
      await openDemo(page);
      await page.waitForSelector('.kpi');
      await page.evaluate(() => (location.hash = '#historique'));
      const wait = page.locator('#view [aria-busy="true"] > [role="status"]');
      await wait.first().waitFor({ timeout: 15000 });
      const text = await wait.first().innerText();
      check(/^Chargement/.test(text), `attente annoncée : texte inattendu « ${text} »`);
      const zone = await wait.first().evaluate((el) => el.parentElement.id);
      release();
      await page.waitForSelector('#view[data-page="historique"][data-ready]', { state: 'attached', timeout: 30000 });
      const busy = await page.evaluate((id) => document.getElementById(id)?.getAttribute('aria-busy') ?? 'absente', zone);
      check(busy === 'absente', `attente annoncée : la zone #${zone} reste aria-busy="${busy}" une fois dessinée`);
    } catch (err) {
      errors.push(`attente annoncée : ${err}`);
    } finally {
      release();
    }
    await ctx.close();
  }
  // #254: while a passphrase is being checked, the demo button cannot start a second unlock.
  {
    progress('déverrouillage unique');
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.route('**/data/keyinfo.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iter: 600000 }) }));
    await ctx.route('**/data/meta.enc.json', async (r) => {
      await new Promise((res) => setTimeout(res, 1500));
      await r.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`déverrouillage: ${e.message}`));
    try {
      await page.goto(base);
      await page.fill('#pass', 'une phrase quelconque');
      await page.click('#unlock button.primary');
      // #890: a wait is not an error: it is not painted in the colour of one (the same element says
      // « Phrase de passe incorrecte. » a moment later, in that colour)
      const waitColour = await page.waitForFunction(() => {
        const m = document.querySelector('#lock-msg');
        return m?.textContent === 'Déchiffrement…' ? getComputedStyle(m).color : null;
      });
      const colours = { wait: await waitColour.jsonValue() };
      check(await page.isDisabled('#demo'), 'déverrouillage : le bouton de démo reste cliquable pendant le déchiffrement');
      await page.waitForSelector('#pass:not([disabled])', { timeout: 15000 });
      check(!(await page.locator('header.top').count()), 'déverrouillage : un jeu de données s’est ouvert');
      colours.error = await page.evaluate(() => getComputedStyle(document.querySelector('#lock-msg')).color);
      const failure = ((await page.textContent('#lock-msg')) ?? '').trim();
      check(!!failure && failure !== 'Déchiffrement…', `déverrouillage : l'échec n'est pas dit (« ${failure} »)`);
      check(colours.wait !== colours.error, `déverrouillage : « Déchiffrement… » est peint dans la couleur d'une erreur (${colours.wait}, #890)`);
    } catch (err) {
      errors.push(`déverrouillage : ${err}`);
    }
    await ctx.close();
  }
  // S-8.9: Trusted Types enforced (a raw string is refused) and libsodium still works under it.
  {
    const ctx = await browser.newContext();
    await ctx.addInitScript(recordViolations);
    const page = await ctx.newPage();
    await page.goto(base);
    await page.waitForSelector('#demo');
    const raw = await page.evaluate(() => {
      try {
        document.body.insertAdjacentHTML('beforeend', '<b>brut</b>');
        return 'accepté';
      } catch (e) {
        return e.name;
      }
    });
    if (raw !== 'TypeError') errors.push(`Trusted Types non appliqué : innerHTML brut ${raw}`);
    // The violation event comes in a LATER task (CSP « report a violation » queues it; measured in
    // Chromium and WebKit: not there synchronously nor after a microtask, there after a task). Read
    // in the next evaluate, it was missed once in four WebKit runs on a loaded machine: waited for.
    const seen = await page
      .waitForFunction(() => window.__csp.some((v) => v.startsWith('require-trusted-types-for')), null, { timeout: 5000 })
      .then(() => true, () => false);
    if (!seen) errors.push('Trusted Types : aucune violation signalée pour un innerHTML brut');
    const sodium = readdirSync('dist/assets').find((f) => f.startsWith('libsodium-wrappers-') && f.endsWith('.js'));
    const sealed = await page.evaluate(async (path) => {
      const { default: s } = await import(path);
      await s.ready;
      const kp = s.crypto_box_keypair();
      return s.crypto_box_seal(s.from_string('test'), kp.publicKey).length;
    }, `./assets/${sodium}`);
    if (sealed !== 4 + 48) errors.push(`libsodium sous Trusted Types : scellement inattendu (${sealed})`);
    await ctx.close();
  }
  // #237: inside another page's frame, neither the unlock form nor the demo is rendered.
  {
    progress('anti-clickjacking');
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.setContent(`<!doctype html><title>cadre</title><iframe src="${base}" width="800" height="600"></iframe>`);
    const frame = await page.waitForSelector('iframe').then((el) => el.contentFrame());
    await frame.waitForSelector('#framed', { timeout: 15000 }).catch(() => errors.push('cadre : message « ouvrir directement » absent'));
    if (await frame.locator('#unlock, #pass, #demo').count()) errors.push('cadre : l’écran de déverrouillage est rendu dans un iframe');
    await ctx.close();
  }
  await browser.close();
} catch (err) {
  errors.push(String(err));
} finally {
  server.kill();
}
known.report();
if (errors.length) {
  failed = true;
  console.error(errors.join('\n'));
}
console.log(failed ? 'E2E : ÉCHEC' : 'E2E : OK (captures dans ' + OUT + ')');
process.exit(failed ? 1 : 0);
