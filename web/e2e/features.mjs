// v1.4 checks, on Chromium (job e2e) and on WebKit (job e2e-webkit, S-7.9: Safari iOS):
// - S-7.9: the five tabs of the demo render on an iPhone; a remembered key erased by the
//   browser is explained on the lock screen (« … a effacé la clé, vos données sont intactes »);
// - S-2.3: an invoice is reconciled and the gap explained (Synthèse);
// - S-6.2: a works marker gives the signature before / after and kWh/m² (Analyse);
// - S-6.6: the research export is anonymised (no name, no real date) and carries its licence.
// Run after `npm run build`: node e2e/features.mjs   (E2E_BROWSER=webkit|chromium, port E2E_PORT)
import { readFileSync } from 'node:fs';
import { axeAudit, axeKept, frames, settled, startPreview, turn } from './lib.mjs';
import { argon2Folder } from './argon2-data.mjs';
import { displayOptions, measureHeight } from './hauteurs-limites.mjs';
import { chromium, devices, webkit } from 'playwright';
import { capturesOut } from './captures.mjs';
import { relay, unservedRequests } from './relais.mjs';

const BROWSER = process.env.E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4181));

const errors = [];
const check = (ok, msg) => ok || errors.push(`${BROWSER}: ${msg}`);
const t0 = Date.now();
const progress = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${BROWSER} ${s}`);

/** #556: the page shown holds in its limit (e2e/hauteurs-limites.mjs, written once); its margin is printed. */
async function checkHeight(page, route, display) {
  const m = await measureHeight(page, route, display);
  progress(`${route} (${display}) : ${m.h} px, limite ${m.max}, marge ${m.margin} px`);
  check(m.ok, m.message);
}

/**
 * #260: the view is drawn and every lazy card, document and chart it started has settled
 * (`#view[data-ready]`, set by src/ready.ts). Wait for it instead of a fixed delay, and before
 * checking that something is ABSENT (a lazy card that would come late must fail the test).
 */
const ready = (page, timeout = 30000) => page.waitForSelector('#view[data-ready]', { state: 'attached', timeout });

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

/** #736: the secondary filters of Historique (usage, granularity, detail, year) are folded under « Filtres ». */
async function openFilters(page) {
  const s = page.locator('#view details.filters-more:not([open]) > summary');
  if (await s.count()) await s.click();
}

/**
 * #308: every card of v1.5 at its new place (docs/design/architecture-cible.md § 3): each page is
 * opened and must show the listed elements. « text: » checks a sentence of the page instead.
 */
const DESTINATIONS = {
  // #311: period, verdict and its gauge, 3 tiles, alerts, what counted, consumption and cold, AI summary
  accueil: ['.periodbar [data-set=home]', '.periodbar .scope', '.verdict .month-strip', '.home-tiles .kpi', '#todo .list .row', '#counted-card .list .row', 'text:Poêle à bois (Cuisine)', '#thread-card .thread-bars span.next', '#thread-card .thread-heads .num', '#todo a.row[href="#outils-economies"]', '#insight-card .md', 'a[href="#historique"]', '#week-card #week-ahead .week-figures'],
  pieces: ['.periodbar [data-set=pieces]', '#pieces-compare .counted', '.rooms-picker', '#rooms-chart canvas', 'a[href="#confort"]', 'ul[aria-label=Appareils] a[href^="#piece-"]'],
  // #386: winter against winter and « en détail » on the tab, the rest in its sub-pages, each card saying what it counts
  // #394: the cut days of the incident log, said under « Consommation en détail » and in its chart's summary
  historique: ['#cmp-chart canvas', '#cmp-card .card-period', '#cmp-card .counted', '#explore-card #main-chart canvas', '#explore-card #cut-note', '#main-chart[aria-label*="Jours de coupure"]', '#explore-card [data-set=cat]', '#explore-card [data-set=gran]', '#explore-card .counted', '#history-more a[href="#historique-froid"]'],
  'historique-annees': ['#years-card table', '#years-card .card-period', '#years-card .counted', '#years-card button.term[data-term=dju]', 'text:Totaux par année'],
  'historique-changements': ['#rooms-waterfall canvas', '#changes-card .card-period', '#changes-card .counted'],
  'historique-froid': ['#sig-chart canvas', '#sig-card .counted', '#sig-wind table', 'text:Le vent explique', '#indoor-sig-chart canvas'],
  'historique-jours': ['#unusual-card .card-period', '#unusual-card .counted'],
  'historique-calendrier': ['#cal-chart canvas', '#calendar-card .card-period', '#calendar-card .counted', '#absence-card'], // #754: the absences live here
  'historique-station': ['#station-chart canvas', '#station-table table'],
  'historique-flambees': ['#fires-card [data-fire-day]', '#fires-card .fires-grid', '#fires-card [data-fire-answer=yes]', 'text:Confiance'], // #469
  // #301: part of the usages, maximum power (shedding in « Voir les valeurs »), then the detail pages
  usages: ['#linky-chart canvas', '#pmax-chart canvas', '#offload-zone table', '#share-card .counted', '#power-card .counted', '#peak-time', 'a[href="#usages-veille"]', 'a[href="#usages-heures-creuses"]'],
  'usages-journee': ['#curve-typical canvas', '#curve-day-chart canvas', '#hour-grid canvas', '#curve-card .counted'],
  'usages-veille': ['#standby-card .counted', 'text:en permanence'],
  'usages-flux': ['.flow .row[href^="#piece-"]', '.flow .row[href="#chauffe-eau"]', '#flow-card .counted'],
  'usages-autres': ['#bd-parts .row', '#breakdown-card .counted'],
  'usages-heures-creuses': ['#offpeak-chart canvas', '#offpeak-card .counted', 'text:Heures pleines / creuses'],
  // #498 (D29): the summary and its list, then one sub-page per card of the former single page
  confort: ['#comfort-summary .verdict', '#comfort-summary .verdict a[href="#confort-humidite"]', 'text:Humidité · Cave', 'text:Froid · hiver', '#comfort-more a[href="#confort-co2"]', '#comfort-more a[href="#confort-pression"]'],
  'confort-co2': ['[data-comfort=show-bedrooms]', '#co2-1 canvas'],
  'confort-humidite': ['#humid-0 canvas', '#humid-1 canvas', '#humid-bedrooms [data-comfort=show-bedrooms]', 'text:point de rosée'],
  'confort-froid': ['#cold-chart canvas', 'select[data-comfort=threshold]'],
  'confort-fenetres': ['#windows-chart canvas', '#windows-card table'],
  'confort-niveau-inferieur': ['#lower-card #lower-setup', '#lower-card [data-lower-room]'],
  'confort-sondes': ['#probe-0 canvas', '#probe-links select[data-map-room]'],
  'confort-capteurs': ['#ha-card table'],
  'confort-pression': ['#pressure-card table', 'text:bruyante'],
  'chauffe-eau': ['#wh-month-chart canvas', '#contactor-line:not([hidden])'],
  etat: ['#quality', '.status-list', '#devices-card a[href="#parametres-sources"]', '#quality-years .year-verdict', '#incidents .incident-list li', 'text:h sans Internet', 'text:coupure de courant', '#quality-sources [data-source=heating] .gaps li', '#quality-sources [data-source=station]', '#quality-fine [data-source=linky30]', '#quality-fine [data-source=room30]', 'text:Année par année'],
  rapport: ['.report .kpis', '#report-offers table'],
  'outils-offres': ['#offers-chart canvas', '#market-card h2'],
  'outils-voiture': ['#ev-card #ev-result table'],
  'outils-pac': ['#hp-card #hp-result table', '#hp-card #hp-wood', '#hp-card .bill-lines', 'text:À montrer à l’installateur'],
  // #356: production profile, result per size (prices of the contract offered), amiante, hypotheses
  'outils-solaire': ['#solar-card #solar-profile strong', '#solar-result h3', '#solar-result .list .row', '.sim-note', 'text:amiante', 'text:Hypothèses de ce résultat', 'text:pilotage avant la batterie'],
  // #453: the water heater's year, the three options (COP offered as an assumption), legionella under 55 °C not shown by default
  'outils-thermodynamique': ['#hw-card #hw-result .list .row', '.sim-note', 'text:Hypothèses de ce résultat', 'text:Un chauffe-eau thermodynamique', 'text:proposé, non saisi', 'text:de moins par an'], // #499: a saving, not a negative cost
  outils: ['a[href="#etat"] .swatch', 'a[href="#outils-economies"] .s', 'a[href="#outils-gestes"] .s', 'a[href="#outils-offres"] .s', 'a[href="#parametres-securite"]', 'text:Sauvegarde chiffrée'],
  'outils-consigne': ['#setpoint-card #sp-result', '.sim-note', 'text:Simulation'],
  // the gains of the other screens ranked by euros: the demo has an offer cheaper than its contract and a signature
  'outils-economies': ['ol.gestes #geste-offre .geste-eur', '#geste-consigne a[href="#outils-consigne"]', 'a[href="#usages-veille"] .s', 'text:par an'],
  'outils-gestes': ['#acts-form #act-save', '#acts-list li.act [data-act-edit]', 'text:Comment c’est calculé'], // #808
  'outils-teletravail': ['#telework-card'],
  'outils-depart': ['#depart-card #dep-total', '#depart-card .bill-lines', '.dep-steps', '.sim-note'],
  'outils-facture': ['#invoice-card #inv-add'],
  'historique-volets': ['#shutters-card', '#shutters-card .card-period', '#shutters-card .counted', '#shutters-auto table', 'text:Relevé automatique', '#shutters-result'],
  'outils-analyse': ['#insight-card .insight-usage'],
  'outils-questions': ['#questions-card [data-question]'],
  'outils-exports': ['#export', '[data-export-long=csv]', '[data-export-long=json]', '[data-research]', '#backup', '#carry-save', '#carry-open'],
  'parametres-contrat': ['[data-pmode]', '#contract-share'],
  // #366: the stove's wood (demo: three purchases, two seasons), on Accueil too (winter against winter: e2e/expliquer.mjs)
  'parametres-logement': ['#wood-card [aria-label="Bois par saison"] .row', '#wood-card #wood-add', '#works-card [data-works-surface]', 'a[href="#usages-autres"]', '#location-card #loc-edit', 'text:Commune d'],
  'parametres-sources': ['#sources-state a[href="#etat"]', '#gh-login', '#secrets-form, #setup-open', '#plug-names-card [data-shelly-role]'],
  'parametres-objectifs': ['#money-card #budget-input', '#co2-input', '[data-threshold]', '#cold-card [data-cold-room]'],
  'parametres-affichage': ['[data-set=theme]', '[data-toggle=simple]', 'select[data-pin]', '[data-toggle=household]'],
  'parametres-foyer': ['#invite-open', '#tenant-card #tenant-on'],
  'parametres-reprise': ['#handover-print', '#handover-phrase .handwrite', '#handover-accounts table'], // #1198
  'parametres-securite': ['select[data-lock-after]', '#backup', '#carry-save', '#lock'],
  'parametres-apropos': ['#legal-open', '#build-info', 'text:Ce qui est public'],
};

async function audit(page, where) {
  progress(`axe ${where}`);
  const { violations } = await axeAudit(page).analyze();
  for (const v of violations.filter(axeKept)) {
    const nodes = v.nodes.slice(0, 3).map((n) => n.target.join(' '));
    errors.push(`${BROWSER} ${where} : axe ${v.impact} « ${v.id} » ${v.help} → ${nodes.join(' | ')}`);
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

const recordViolations = () => {
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${(e.sample || '').slice(0, 60)}`.trim()));
};
const checkViolations = async (page, where) => {
  for (const v of await page.evaluate(() => window.__csp ?? [])) errors.push(`${BROWSER} ${where}: violation CSP ${v}`);
};

/**
 * #840: the ECharts instances alive (src/charts.ts notes them on <html data-charts-live>) against
 * those drawn on an element of the page. More alive than drawn: a chart whose element was
 * rewritten without being disposed, kept in memory until the page is reloaded.
 */
const chartsAlive = (page) =>
  page.evaluate(() => ({
    live: Number(document.documentElement.dataset.chartsLive ?? 'NaN'),
    shown: [...document.querySelectorAll('[_echarts_instance_]')].filter((el) => el.isConnected && el.getAttribute('_echarts_instance_')).length,
  }));
/** Charts alive with no element in the page; `before`: the same count before the gestures (each card judged alone). */
async function checkNoLeak(page, where, gestures, before = 0) {
  const c = await chartsAlive(page);
  check(c.shown > 0 && c.live - c.shown === before, `#840 ${where} : ${c.live} graphiques ECharts vivants pour ${c.shown} dessinés après ${gestures} gestes (${before} perdus avant)`);
}
const leaked = async (page) => {
  const c = await chartsAlive(page);
  return c.live - c.shown;
};

/** Previous full month of the demo, from the date input bounds. */
function previousMonth(max) {
  const [y, m] = max.split('-').map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const mm = String(pm).padStart(2, '0');
  return [`${py}-${mm}-01`, `${py}-${mm}-${last}`];
}

try {
  const engine = BROWSER === 'webkit' ? webkit : chromium;
  const browser = await engine.launch();
  const iphone = displayOptions('iphone', devices);

  // ---------------------------------------------------------------- S-7.9: key erased by the browser
  {
    const ctx = await browser.newContext(iphone);
    await ctx.route('**/data/keyinfo.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iter: 1000 }) }));
    await ctx.addInitScript(() => {
      if (!sessionStorage.getItem('e2e-marked')) {
        sessionStorage.setItem('e2e-marked', '1');
        localStorage.setItem('intuis-history:remembered', JSON.stringify({ source: 'data', at: Date.now() - 3 * 86400000 }));
      }
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${BROWSER} éviction: ${e.message}`));
    await page.goto(base);
    await page.waitForSelector('#pass', { timeout: 15000 });
    const notice = await page.locator('#lock-notice p').innerText().catch(() => '');
    check(/^iOS a effacé la clé, vos données sont intactes/.test(notice), `éviction : message attendu sur iPhone, lu « ${notice} »`);
    await page.screenshot({ path: `${OUT}/${BROWSER}-cle-effacee.png`, fullPage: true });
    await audit(page, 'verrou-cle-effacee');
    await page.reload();
    await page.waitForSelector('#pass');
    check(!(await page.locator('#lock-notice').count()), 'éviction : le message revient après rechargement');
    await ctx.close();
  }

  // a site that answers with an error is not a site without data: the form stays, the reason is said
  {
    const ctx = await browser.newContext({ ...iphone, serviceWorkers: 'block' });
    await ctx.route('**/data/keyinfo.json', (r) => r.fulfill({ status: 503, body: '' }));
    const page = await ctx.newPage();
    await page.goto(base);
    await page.waitForSelector('.lock-card', { timeout: 15000 });
    const card = await page.locator('.lock-card').innerText();
    check((await page.locator('#pass').count()) === 1 && /HTTP 503/.test(card) && !/Aucune donnée/.test(card), `site en panne : écran « ${card.slice(0, 200)} »`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- #139: a data folder in Argon2id
  // The demo re-encrypted as after `rekey --kdf argon2id`, served as real data: the app opens it
  // under its CSP (WebAssembly), a wrong phrase is refused as before, and the Argon2id code is
  // fetched only once a version 2 keyinfo.json is unlocked (not with the lock screen).
  {
    progress('#139 dossier Argon2id');
    const { files, before, sealBefore } = await argon2Folder('dist/demo', 'demo');
    const ctx = await browser.newContext({ ...iphone, serviceWorkers: 'block' });
    // B1: notes of this device sealed before the rekey (same phrase: carried over) and one sealed
    // with another phrase (kept untouched, said by the banner, erased only on request).
    const NOTES = {
      'intuis-history:sealed-with:data': JSON.stringify(before),
      'intuis-history:invoices:data': await sealBefore([]),
      'intuis-history:works:data': JSON.stringify({ iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
    };
    await ctx.addInitScript((notes) => {
      if (sessionStorage.getItem('e2e-notes')) return;
      sessionStorage.setItem('e2e-notes', '1');
      for (const [k, v] of Object.entries(notes)) localStorage.setItem(k, v);
    }, NOTES);
    await ctx.route('**/data/*', (r) => {
      const body = files.get(new URL(r.request().url()).pathname.split('/').pop());
      return body ? r.fulfill({ contentType: 'application/json', body }) : r.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${BROWSER} argon2id: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${BROWSER} argon2id (console): ${m.text()}`));
    const chunks = [];
    page.on('request', (r) => /\/assets\/argon2-[^/]*\.js$/.test(r.url()) && chunks.push(r.url()));
    try {
      await page.goto(base);
      await page.waitForSelector('#pass');
      check(chunks.length === 0, 'argon2id : le code Argon2id est chargé avec l’écran de déverrouillage');
      await page.fill('#pass', 'pas la bonne phrase');
      await page.click('#unlock button.primary');
      await page.waitForFunction(() => /incorrecte/.test(document.querySelector('#lock-msg')?.textContent ?? ''), null, { timeout: 30000 });
      check(chunks.length === 1, `argon2id : code Argon2id chargé ${chunks.length} fois`);
      await page.fill('#pass', 'demo');
      const t = Date.now();
      await page.click('#unlock button.primary');
      await ready(page, 60000);
      progress(`#139 dossier Argon2id ouvert en ${Date.now() - t} ms (dérivation, déchiffrement et premier écran)`);
      check(await page.locator('header.top').count(), 'argon2id : l’application ne s’est pas ouverte');
      const kept = await page.evaluate(() => ({
        invoices: localStorage.getItem('intuis-history:invoices:data'),
        works: localStorage.getItem('intuis-history:works:data'),
        params: JSON.parse(localStorage.getItem('intuis-history:sealed-with:data') ?? 'null'),
      }));
      check(kept.invoices && kept.invoices !== NOTES['intuis-history:invoices:data'], 'notes : la note scellée avant le rekey n’a pas été rescellée');
      check(kept.works === NOTES['intuis-history:works:data'], 'notes : une note illisible a été modifiée');
      check(kept.params?.v === 2, `notes : paramètres retenus ${JSON.stringify(kept.params)}`);
      const banner = await page.locator('#notes-banner').innerText().catch(() => '');
      check(/^1 note gardée sur cet appareil ne s’ouvre pas/.test(banner), `notes : bandeau attendu, lu « ${banner} »`);
      await page.screenshot({ path: `${OUT}/${BROWSER}-notes-illisibles.png`, fullPage: true });
      await audit(page, 'notes-illisibles');
      // #518: never erased in one gesture: asked again, « Garder » keeps it and takes the focus
      await page.click('#notes-erase');
      check(await page.locator('#notes-confirm').isVisible(), 'notes : pas de confirmation avant d’effacer');
      check((await page.evaluate(() => document.activeElement?.id)) === 'notes-erase-no', 'notes : le focus ne va pas sur « Garder »');
      check((await page.evaluate(() => localStorage.getItem('intuis-history:works:data'))) === NOTES['intuis-history:works:data'], 'notes : effacée avant la confirmation');
      await audit(page, 'notes-illisibles-confirmer');
      await page.click('#notes-erase-no');
      check(!(await page.locator('#notes-confirm').isVisible()) && (await page.locator('#notes-erase').isVisible()), 'notes : « Garder » ne referme pas la confirmation');
      check((await page.evaluate(() => localStorage.getItem('intuis-history:works:data'))) === NOTES['intuis-history:works:data'], 'notes : « Garder » a effacé la note');
      await page.click('#notes-erase');
      await page.click('#notes-erase-yes');
      check(!(await page.locator('#notes-banner').count()), 'notes : le bandeau reste après « Effacer définitivement »');
      check((await page.evaluate(() => localStorage.getItem('intuis-history:works:data'))) === null, 'notes : la note illisible n’a pas été effacée');
    } catch (err) {
      errors.push(`${BROWSER} argon2id : ${err}`);
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- #334 / #335: session under /Netatmo/
  // Served under a sub-path like GitHub Pages (the storage names depend on it, #229): the demo
  // files answer as real data (passphrase « demo »). The legacy names are migrated once; with
  // « Rester connecté » a reload keeps the app open; a tab left alone does not log out the tab
  // in use; after the inactivity delay it locks and says why. Fake clock (Playwright).
  {
    progress('session sous /Netatmo/');
    const sub = `${base}Netatmo/`;
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.clock.install();
    await ctx.route('**/Netatmo/**', async (r) => {
      const rest = new URL(r.request().url()).pathname.slice('/Netatmo/'.length);
      const url = rest.startsWith('data/') ? `${base}demo/${rest.slice(5)}` : `${base}${rest}`;
      await relay(r, url);
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${BROWSER} session: ${e.message}`));
    const locked = (p) => p.locator('#pass').count().then(Boolean);
    try {
      // names of v1.4 (before #229), on the same origin
      await page.goto(base);
      await page.waitForSelector('#demo');
      await page.evaluate(
        () =>
          new Promise((res) => {
            localStorage.setItem('intuis-history:remembered', JSON.stringify({ source: 'data', at: Date.now() }));
            localStorage.setItem('intuis-history:state', JSON.stringify({ comfortThreshold: 18 }));
            const req = indexedDB.open('intuis-history', 1);
            req.onupgradeneeded = () => req.result.createObjectStore('keys');
            req.onsuccess = () => (req.result.close(), res());
            req.onerror = () => res();
          }),
      );
      await page.goto(sub);
      await page.waitForSelector('#pass', { timeout: 15000 });
      const ls = (k) => page.evaluate((k) => localStorage.getItem(k), k);
      const dbs = () => page.evaluate(async () => (indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : null));
      check((await ls('intuis-history@Netatmo:migrated')) === '1', 'migration : marque absente');
      check((await ls('intuis-history:remembered')) === null, 'migration : ancienne marque de clé gardée');
      check(JSON.parse((await ls('intuis-history@Netatmo:state')) ?? '{}').comfortThreshold === 18, 'migration : préférences non reprises');
      await page.waitForFunction(async () => !indexedDB.databases || !(await indexedDB.databases()).some((d) => d.name === 'intuis-history'), null, { timeout: 5000 }).catch(() => errors.push(`${BROWSER} migration : ancienne base IndexedDB gardée`));

      // #335: show / hide the passphrase
      const toggle = page.locator('#unlock .reveal');
      check((await toggle.getAttribute('aria-pressed')) === 'false', 'afficher : aria-pressed absent');
      check(/Afficher la phrase de passe/.test(await toggle.innerText().catch(() => '')) || /Afficher la phrase de passe/.test((await toggle.getAttribute('title')) ?? ''), 'afficher : libellé absent');
      const box = await toggle.boundingBox();
      check(box && box.width >= 44 && box.height >= 44, `afficher : cible de ${box?.width}×${box?.height} px`);
      await page.fill('#pass', 'phrase fausse');
      await toggle.click();
      check((await page.getAttribute('#pass', 'type')) === 'text' && (await toggle.getAttribute('aria-pressed')) === 'true', 'afficher : la phrase reste masquée');
      check((await page.getAttribute('#pass', 'autocomplete')) === 'off', 'afficher : autocomplétion gardée sur le champ en clair');
      await audit(page, 'verrou-phrase-affichee');
      check(await page.isChecked('#remember'), '« Rester connecté » non coché par défaut');
      await page.uncheck('#remember'); // #1138: a shared device
      await page.click('#unlock button.primary');
      check((await page.getAttribute('#pass', 'type')) === 'password', 'afficher : la phrase reste en clair après validation');
      await page.waitForFunction(() => document.querySelector('#lock-msg')?.textContent === 'Phrase de passe incorrecte.', null, { timeout: 30000 });
      check((await page.getAttribute('#pass', 'autocomplete')) === 'current-password', 'afficher : autocomplete non rétabli');
      check(!(await page.isChecked('#remember')), '#1138 : « Rester connecté » recoché après une phrase de passe fausse');
      check((await page.evaluate(() => document.activeElement?.id)) === 'pass', '#1145 : le focus n’est pas revenu à la phrase de passe après un échec');
      await page.check('#remember');

      // #334: « Rester connecté », then reload
      await page.fill('#pass', 'demo');
      await page.click('#unlock button.primary');
      await ready(page, 60000);
      await page.evaluate(() => localStorage.setItem('intuis-history:sentinelle', '1'));
      for (let i = 0; i < 2; i++) {
        await page.reload();
        await page.waitForSelector('#pass, #view[data-ready]', { state: 'attached', timeout: 60000 });
        check(!(await locked(page)), `rechargement ${i + 1} : la phrase de passe est redemandée`);
      }
      check((await ls('intuis-history:sentinelle')) === '1', 'migration : rejouée au rechargement');
      check((await dbs())?.includes('intuis-history@Netatmo') ?? true, 'clé mémorisée : base IndexedDB absente');

      // a second tab in use, this one left alone: nobody is logged out
      const other = await ctx.newPage();
      await other.goto(sub);
      await ready(other, 60000);
      for (let i = 0; i < 17; i++) {
        await ctx.clock.runFor(60_000);
        await other.keyboard.press('Shift');
      }
      check(!(await locked(page)), 'onglet laissé seul verrouillé alors qu’un autre est utilisé');
      await other.reload();
      await other.waitForSelector('#pass, #view[data-ready]', { state: 'attached', timeout: 60000 });
      check(!(await locked(other)), 'onglet utilisé : déconnecté au rechargement à cause de l’onglet laissé seul');

      // nobody for 15 min: locked, and the lock screen says why (also after a reload)
      // #1144: windows left open (research export on one tab, chart settings on the other)
      await page.evaluate(() => (location.hash = '#outils-exports'));
      await page.click('[data-research]');
      await page.waitForSelector('#research-dialog[open]', { timeout: 30000 });
      await other.evaluate(() => (location.hash = '#historique'));
      await other.locator('[data-chart-settings]').first().click();
      await other.waitForSelector('#chart-sheet[open]', { timeout: 30000 });
      await ctx.clock.runFor(16 * 60_000);
      for (const p of [other, page]) {
        await p.waitForSelector('#lock-notice', { timeout: 15000 }).catch(() => {});
        const n = await p.locator('#lock-notice p').innerText().catch(() => '');
        check(/^Verrouillé après 15\smin sans activité/.test(n), `inactivité : message attendu, lu « ${n} »`);
        const tab = await p.title();
        check(tab === 'Historique énergie', `D100 : une fois verrouillé, l’onglet dit encore « ${tab} »`);
        const left = await p.evaluate(() => [...document.querySelectorAll('dialog')].map((d) => d.id));
        check(!left.length, `#1144 : fenêtre laissée sur l’écran verrouillé (${left.join(', ')})`);
        const hit = await p.evaluate(() => {
          const input = document.getElementById('pass');
          input?.scrollIntoView({ block: 'center' });
          const r = input?.getBoundingClientRect();
          return !!r && document.elementFromPoint(r.left + 20, r.top + r.height / 2) === input;
        });
        check(hit, '#1144 : la phrase de passe est recouverte sur l’écran verrouillé');
      }
      await other.reload();
      await other.waitForSelector('#pass', { timeout: 15000 });
      check(/sans activité/.test(await other.locator('#lock-notice p').innerText().catch(() => '')), 'inactivité : message perdu au rechargement');
      await other.screenshot({ path: `${OUT}/${BROWSER}-verrou-inactivite.png`, fullPage: true });
      await audit(other, 'verrou-inactivite');
    } catch (err) {
      errors.push(`${BROWSER} session : ${err}`);
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- the anonymised report (#1139-#1143, #1146)
  progress('rapport anonymisé');
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} rapport anonymisé: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && errors.push(`${BROWSER} rapport anonymisé (console): ${m.text()}`));
    try {
      await p.goto(base);
      await p.click('#demo');
      await ready(p);
      await go(p, 'rapport');
      await p.click('#report-anon');
      await p.waitForSelector('.anon-report #anon-chart canvas', { timeout: 30000 });
      await settled(p);
      // #1146: opened, the focus is on the title of the new report, not lost on <body>
      const active = () => p.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.textContent?.trim().slice(0, 40)}`);
      check((await active()) === 'H2 Rapport anonymisé', `#1146 : focus après l’ouverture du rapport anonymisé sur « ${await active()} »`);
      const years = await p.locator('[data-anon-year] option').evaluateAll((o) => o.map((x) => x.value));
      await p.focus('[data-anon-year]');
      await p.selectOption('[data-anon-year]', years[1]);
      await settled(p);
      check((await p.evaluate(() => document.activeElement?.hasAttribute('data-anon-year'))) === true, `#1146 : focus perdu au changement d’année (« ${await active()} »)`);
      // #1142: the months lost or partial are said as in the full report, and the values are in a table
      await p.selectOption('[data-anon-year]', years[0]);
      await settled(p);
      const table = () => p.locator('#view details[data-values-of] tbody').first().evaluate((t) => t.textContent.replace(/\s+/g, ' '));
      const notes = async (id) => {
        const chart = p.locator(`#${id}`);
        await chart.scrollIntoViewIfNeeded();
        const box = await chart.boundingBox();
        const seen = new Set();
        for (let x = 0.08; x < 1; x += 0.02) {
          await p.mouse.move(box.x + box.width * x, box.y + box.height * 0.75);
          await frames(p);
          for (const t of await p.locator(`#${id} .tt-note`).allTextContents()) seen.add(t);
        }
        await p.mouse.move(0, 0);
        return [...seen].sort().join(' | ');
      };
      const anonNotes = await notes('anon-chart');
      const anonTable = (await p.locator('#view details[data-values-of="anon-chart"]').count()) ? await table() : '';
      check(!!anonTable, '#1142 : pas de tableau des valeurs sous le graphique anonymisé');
      await p.locator('#view [data-anon-close]').click().catch(() => {});
      await go(p, 'accueil');
      await go(p, 'rapport');
      await p.selectOption('select[data-set="reportYear"]', years[0]);
      await settled(p);
      const fullNotes = await notes('report-chart');
      check(!!fullNotes && anonNotes === fullNotes, `#1142 : marques du graphique anonymisé « ${anonNotes} », du rapport complet « ${fullNotes} »`);
      check(anonTable === (await table()), '#1142 : le tableau du graphique anonymisé ne dit pas les valeurs du rapport complet');
      await p.click('#report-anon');
      await p.waitForSelector('.anon-report #anon-chart canvas', { timeout: 30000 });
      await settled(p);
      // #1139: « à climat égal » as the full report says it (the stove's wood with it)
      const climate = () => p.locator('#view .facts li', { hasText: 'À climat égal' }).innerText().then((t) => t.replace(/\s+/g, ' '));
      const anonClimate = await climate();
      await p.locator('#view [data-anon-close]').click();
      await settled(p);
      const fullClimate = await climate();
      check(/bois du poêle|arrêtés|autre mode/.test(fullClimate), `#1139 : la démo ne dit plus le poêle (« ${fullClimate} »)`);
      check(anonClimate === fullClimate, `#1139 : anonymisé « ${anonClimate} », complet « ${fullClimate} »`);
      await p.click('#report-anon');
      await p.waitForSelector('.anon-report #anon-chart canvas', { timeout: 30000 });
      await settled(p);
      // #1141: on paper the sheet has its margins (the page's own are 0, to leave the address out)
      await p.emulateMedia({ media: 'print' });
      const pad = await p.locator('.anon-report').evaluate((el) => [parseFloat(getComputedStyle(el).paddingTop), parseFloat(getComputedStyle(el).paddingLeft)]);
      check(pad[0] >= 50 && pad[1] >= 55, `#1141 : marges du PDF anonymisé ${pad.join(' × ')} px (14 × 16 mm attendus)`);
      await p.emulateMedia({ media: 'screen' });

      // #1140: a redraw of the page (theme of the system, a chart setting) keeps the anonymised report
      // the redraw may come after the gesture (the event of the theme): wait for a new sheet, not the old one
      const mark = () => p.locator('#view .anon-report').evaluate((el) => (el.dataset.drawnBefore = '1'));
      const anonymised = async (when) => {
        const drawn = await p
          .waitForSelector('#view[data-ready] .anon-report:not([data-drawn-before]) #anon-chart canvas', { timeout: 30000 })
          .then(() => true, () => false);
        check(drawn && !(await p.locator('#report-chart').count()), `#1140 : après ${when}, le rapport anonymisé n’est pas redessiné (rapport nominatif ?)`);
      };
      await mark();
      await p.emulateMedia({ colorScheme: 'dark' });
      await anonymised('le passage au thème sombre');
      await mark();
      await p.locator('#view [data-chart-settings]').first().click();
      await p.locator('#chart-sheet [data-chart-pref="points"]').click();
      await p.locator('#chart-sheet button[type=submit]').click();
      await anonymised('un réglage de graphique');
      // ... and only while the report is shown: left, it opens again with the full report
      await go(p, 'accueil');
      await go(p, 'rapport');
      check(!(await p.locator('.anon-report').count()), '#1140 : le rapport anonymisé reste après avoir quitté la page');
      await p.click('#report-anon');
      await p.waitForSelector('.anon-report #anon-chart canvas', { timeout: 30000 });
      // #1143: « Rapport complet » goes back to the full report
      await p.locator('#view .anon-report').getByText('Rapport complet').click();
      await turn(p);
      await ready(p);
      check(!(await p.locator('.anon-report').count()) && (await p.locator('#report-chart').count()) === 1, '#1143 : « Rapport complet » ne ramène pas au rapport complet');
    } catch (err) {
      errors.push(`${BROWSER} rapport anonymisé : ${err}`);
    }
    await c.close();
  }

  // above the anonymised report, shown to a third party: neither the name of the home nor the kept selection
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await c.addInitScript(() => localStorage.setItem('intuis-history:state:demo', JSON.stringify({ cat: 'water_heater' })));
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} en-tête anonymisé: ${e.message}`));
    try {
      await p.goto(base);
      await p.click('#demo');
      await ready(p);
      await go(p, 'rapport');
      const name = p.locator('.top .home-name');
      const kept = p.locator('.kept-filter');
      check((await name.isVisible()) && (await kept.isVisible()), 'rapport complet : nom du logement ou sélection gardée absents');
      await p.click('#report-anon');
      await p.waitForSelector('.anon-report #anon-chart canvas', { timeout: 30000 });
      check(!(await name.isVisible()), 'rapport anonymisé : le nom du logement reste au-dessus');
      check(!(await kept.isVisible()), 'rapport anonymisé : la sélection gardée reste au-dessus');
      await p.locator('#view [data-anon-close]').click();
      await settled(p);
      check(await name.isVisible(), 'rapport complet : le nom du logement ne revient pas');
    } catch (err) {
      errors.push(`${BROWSER} en-tête anonymisé : ${err}`);
    }
    await c.close();
  }

  // ---------------------------------------------------------------- #1148: tenant mode, the Linky meter is hidden
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} locataire: ${e.message}`));
    await p.goto(base);
    await p.click('#demo');
    await ready(p);
    await go(p, 'rapport');
    const foot = () => p.locator('#view .report > p.hint').last().innerText();
    check(/compteur Linky/.test(await foot()), `#1148 : témoin, pied du rapport sans Linky (« ${await foot()} »)`);
    await go(p, 'parametres-foyer');
    await p.check('#tenant-on');
    await ready(p);
    await go(p, 'rapport');
    check(!/Linky/.test(await foot()), `#1148 : en mode locataire, le rapport cite encore le compteur (« ${await foot()} »)`);
    await c.close();
  }

  // ---------------------------------------------------------------- #301: a selection kept from the last visit
  progress('sélection gardée');
  for (const answer of ['Réinitialiser', 'Garder']) {
    const c = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    // the last visit chose « Eau chaude » (set once: the app saves the state again afterwards)
    await c.addInitScript(() => {
      if (sessionStorage.getItem('e2e-seeded')) return;
      sessionStorage.setItem('e2e-seeded', '1');
      localStorage.setItem('intuis-history:state:demo', JSON.stringify({ cat: 'water_heater' }));
    });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} sélection gardée: ${e.message}`));
    await p.goto(base);
    await p.click('#demo');
    await ready(p);
    const banner = p.locator('.kept-filter');
    check((await banner.count()) === 1 && /Eau chaude/.test(await banner.innerText()), `#301 : pas de rappel de la sélection gardée au démarrage (${await p.locator('#view').getAttribute('data-page')})`);
    await go(p, 'historique');
    check((await banner.count()) === 1, '#301 : le rappel de la sélection gardée disparaît en changeant de page');
    await p.getByRole('button', { name: answer, exact: true }).click();
    await ready(p);
    check((await banner.count()) === 0, `#301 : le rappel reste après « ${answer} »`);
    const chip = await p.locator('#view .filter-chip').count();
    check(answer === 'Réinitialiser' ? chip === 0 : chip === 1, `#301 : « ${answer} » ${answer === 'Réinitialiser' ? 'garde' : 'retire'} la sélection`);
    if (answer === 'Garder') {
      await go(p, 'accueil');
      check((await banner.count()) === 0, '#301 : le rappel revient après « Garder »');
    }
    await c.close();
  }

  // ---------------------------------------------------------------- #840: a preference of this device that is not what it should be
  // A state edited by hand, written by another version or damaged made setDataset throw
  // (`compareYears: "x"`, `rooms: 5`), out of any `try`: the page stayed on « Chargement » at
  // every opening, « Rester connecté » or not. Each field read back takes its default when it is
  // not of its type or in its bounds (app.ts parseState), the lock delay among the four offered.
  progress('préférences abîmées');
  {
    const c = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await c.addInitScript(() => {
      if (sessionStorage.getItem('e2e-seeded')) return;
      sessionStorage.setItem('e2e-seeded', '1');
      // the demo's own state, and that of the device (theme, lock delay): #1163
      for (const k of ['state', 'state:demo']) localStorage.setItem(`intuis-history:${k}`, JSON.stringify({ compareYears: 'x', rooms: 5, compareSeasons: null, lockAfter: 'abc', prices: { base: 'x' }, theme: 42, contracts: 'x' }));
    });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} préférences abîmées : ${e.message}`));
    await p.goto(base);
    await p.click('#demo');
    const opened = await ready(p, 20000).then(
      () => true,
      () => false,
    );
    // painted: the header of the app, not the « Chargement » skeleton
    const painted = await p.evaluate(() => {
      const h = document.querySelector('header.top');
      if (!h || document.querySelector('.skeleton')) return false;
      const r = h.getBoundingClientRect();
      return !!h.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
    check(opened && painted, '#840 : une préférence abîmée laisse l’appli sur « Chargement »');
    if (opened) {
      await go(p, 'parametres-securite');
      check((await p.locator('select[data-lock-after]').inputValue()) === '15', '#840 : un délai de verrouillage relu « abc » n’est pas ramené à 15 min');
    }
    await c.close();
  }

  // #840: an error while the dataset is installed leads to the error screen: src/views/lock.test.ts
  // (an error of a view's hook is already caught one by one, loader.ts runAll: not forceable here).

  // ---------------------------------------------------------------- demo on an iPhone
  const ctx = await browser.newContext({ ...iphone, acceptDownloads: true });
  await ctx.addInitScript(recordViolations);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${BROWSER}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${BROWSER} console: ${m.text()}`));
  await page.goto(base);
  await page.click('#demo');
  await page.waitForSelector('.kpi', { timeout: 30000 });
  await go(page, 'pieces');
  const roomNames = (await page.locator('.rooms-panel label').allInnerTexts()).map((t) => t.split('\n')[0].replace(/\s*(Chauffage|Chauffe-eau)\s*$/, '').trim());
  const homeName = (await page.locator('.top .home-name').innerText()).replace(/\s*démo$/i, '').trim();
  check(roomNames.length >= 3, `pièces introuvables (${roomNames.join(', ')})`);

  // S-7.9: the five views
  for (const view of ['accueil', 'pieces', 'historique', 'usages', 'confort', 'confort-froid']) {
    progress(`page ${view}`);
    await go(page, view);
    try {
      // #884: the chart of the Accueil is the thread of days, plain HTML (no canvas)
      await page.waitForSelector(view === 'confort' ? '#comfort-summary .verdict' : view === 'confort-froid' ? '#cold-chart canvas' : view === 'accueil' ? '#thread-card .thread-bars span' : '#view .chart canvas', { timeout: 20000 });
    } catch {
      errors.push(`${BROWSER}/${view}: aucun graphique rendu`);
    }
    await ready(page);
    await page.screenshot({ path: `${OUT}/${BROWSER}-iphone-${view}.png`, fullPage: true });
    await checkViolations(page, view);
  }

  // #387: État des données, a verdict per source and the detail folded, holds in 4 screens
  progress('état des données');
  {
    // #938, #939, #940, #943, #944, #945: native leftovers and fields stuck to their neighbours
    {
      const m = async (key, f) => {
        await go(page, key);
        await ready(page);
        return page.evaluate(f);
      };
      const accent = await m('outils-consigne', () => getComputedStyle(document.querySelector('#sp-range')).accentColor);
      check(accent !== 'auto', `#938 : le curseur de la consigne garde la couleur native (accent-color ${accent})`);
      const fs = await m('outils-teletravail', () => getComputedStyle(document.querySelector('fieldset.days-pick')).borderTopStyle);
      check(fs !== 'groove', `#940 : le groupe des jours de télétravail garde le bord natif (${fs})`);
      for (const key of ['outils-thermodynamique', 'outils-solaire', 'outils-voiture']) {
        const hs = await m(key, () => [...document.querySelectorAll('.sim-form')].flatMap((f) => [...f.querySelectorAll('input:not([type=checkbox], [type=radio]), select')].map((e) => Math.round(e.getBoundingClientRect().height))));
        check(hs.length > 1 && new Set(hs).size === 1, `#945 : ${key}, des champs de hauteurs différentes sur le même formulaire (${[...new Set(hs)].join(', ')} px)`);
      }
      // #946: a power simulated in Offres follows the user to the car: said there, and named when it has no tariff
      // (12 kVA is the contract of the demo: nothing to say)
      for (const [kva, want] of [['15', 'Puissance souscrite simulée : 15 kVA'], ['18', 'Base n’est pas comparée'], ['12', null], ['', null]]) {
        await m('outils-offres', () => 0);
        await page.locator('[data-set=simKva]').selectOption(kva);
        const said = await m('outils-voiture', () => document.querySelector('#ev-result').innerText.replace(/\s+/g, ' '));
        if (kva === '15') {
          await page.waitForSelector('#ev-peak h3', { timeout: 15000 });
          const peak = await page.locator('#ev-peak').innerText();
          check(/puissance simulée \(15\skVA\)/.test(peak) && !/aujourd'hui/.test(peak), `#946 : dépassements comptés à la puissance simulée sans le dire (${peak.slice(0, 200)})`);
        }
        check(want ? said.includes(want) : /Avec la voiture/.test(said) && !/simulée/.test(said), `#946 : voiture, puissance simulée « ${kva} » : ${said.slice(-200)}`);
      }
      const chips = await m('outils-questions', () => {
        const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        const page = getComputedStyle(document.body).backgroundColor;
        return [...document.querySelectorAll('.question-list button')].map((e) => { const s = getComputedStyle(e); return { edge: ratio(s.borderTopColor, page), radius: parseFloat(s.borderTopLeftRadius), h: e.getBoundingClientRect().height }; });
      });
      check(chips.length > 0 && chips.every((c) => c.edge >= 3), `#939 : le contour d'une question type est à ${Math.min(...chips.map((c) => c.edge)).toFixed(2)}:1 de la page (3:1 attendu)`);
      check(chips.every((c) => c.radius <= 16), `#939 : une question type garde l'arrondi de pilule (${Math.max(...chips.map((c) => c.radius))} px), son texte sur plusieurs lignes touche la courbe`);
      const power = await m('outils-offres', () => {
        const sel = document.querySelector('select[data-set=simKva]');
        const r = document.createRange();
        r.selectNodeContents(sel.parentElement.firstChild);
        const t = r.getBoundingClientRect();
        const b = sel.getBoundingClientRect();
        return Math.round(b.top >= t.bottom - 1 ? b.top - t.bottom : b.left - t.right);
      });
      check(power >= 4, `#943 : ${power} px entre le libellé « Puissance » et son sélecteur`);
      await go(page, 'outils-facture');
      await ready(page);
      await page.click('#inv-add');
      await page.waitForFunction(() => document.querySelector('#inv-msg')?.textContent.trim());
      const gap = await page.evaluate(() => {
        const b = document.querySelector('#inv-add').getBoundingClientRect();
        // each line of the message: under the button (or beside it), never against it
        return Math.min(...[...document.querySelector('#inv-msg').getClientRects()].map((m) => Math.round(m.top >= b.bottom - 1 ? m.top - b.bottom : m.left - b.right)));
      });
      check(gap >= 8, `#944 : ${gap} px entre le bouton « Comparer cette facture » et son message d'erreur`);
    }
    // #912, #911: « Masquer jusqu'au prochain tarif » removes its own alert: the focus goes to the
    // title of the screen (it fell on body), and the zone of the alert stays for a later fill
    {
      await go(page, 'outils-offres');
      await ready(page);
      const before = await page.evaluate(() => Object.keys(localStorage));
      // the alert lasts 180 days after a new price grid: without it, said by name (not a timeout)
      const shown = await page.locator('#grid-seen').count();
      check(shown === 1, '#912 : pas d’alerte de nouveau tarif dans la démonstration (grille de plus de 180 jours ?) : le contrôle n’éprouve rien');
      if (shown) await page.click('#grid-seen');
      await ready(page);
      const after = await page.evaluate(() => ({ focus: document.activeElement?.id || document.activeElement?.tagName, zone: !!document.getElementById('grid-zone'), alert: !!document.getElementById('grid-seen') }));
      check(!after.alert, '#912 : l’alerte du nouveau tarif reste après « Masquer »');
      check(after.focus === 'page-title', `#912 : après « Masquer jusqu'au prochain tarif », le focus est sur « ${after.focus} », pas sur le titre de l'écran`);
      check(after.zone, '#911 : la zone du nouveau tarif a disparu après son remplissage');
      // the choice is not kept for the checks that follow
      await page.evaluate((keys) => Object.keys(localStorage).filter((k) => !keys.includes(k)).forEach((k) => localStorage.removeItem(k)), before);
      await go(page, 'accueil');
      await go(page, 'outils-offres');
      await ready(page);
      check((await page.locator('#grid-seen').count()) === 1, '#912 : l’alerte du nouveau tarif ne revient pas une fois le choix effacé (le contrôle a laissé une trace)');
    }
    // #798: an offer typed by hand is refused in cents, priced once right, kept encrypted, then erased
    {
      await go(page, 'outils-offres');
      await page.waitForSelector('#market-form summary', { timeout: 15000 });
      await page.click('#market-form summary');
      const type = async (o) => {
        for (const [k, v] of Object.entries(o)) await page.fill(`[data-market="${k}"]`, v);
        await page.click('#market-save');
      };
      await type({ name: 'Fictive', weekHp: '23', weekendHp: '0,16', monthly: '16' });
      check(/entre 0 et 2/.test(await page.locator('#market-card [role=status]').innerText()), '#798 : un prix en centimes n’est pas refusé');
      check((await page.inputValue('[data-market="weekHp"]')) === '23', '#798 : la saisie refusée est perdue');
      check((await page.locator('#market-result').count()) === 0, '#798 : un résultat est donné pour une saisie refusée');
      // a price typed is kept when the page is redrawn before « Comparer » (the power list above)
      await page.fill('[data-market="weekHp"]', '0,2222');
      await page.selectOption('[data-set=simKva]', { index: 1 });
      await page.waitForSelector('#market-form', { timeout: 15000 });
      check((await page.inputValue('[data-market="weekHp"]')) === '0,2222', '#798 : le prix tapé est perdu quand on change la puissance');
      // #946, #1035: no Base offer above 15 kVA: the two others are compared, and it is said, here and on
      // the electric car, where the power simulated holds too
      await page.selectOption('[data-set=simKva]', '18');
      await ready(page);
      const offers18 = await page.evaluate(() => ({ note: document.querySelector('#offers-nobase')?.innerText ?? '', head: [...document.querySelectorAll('#offers-table th')].map((e) => e.textContent) }));
      check(/Base n’est pas comparée/.test(offers18.note), `#1035 : à 18 kVA, l’absence de Base n’est pas dite (${offers18.note})`);
      check(offers18.head.length === 3 && !offers18.head.includes('Base'), `#1035 : à 18 kVA, le tableau des années garde Base (${offers18.head})`);
      await go(page, 'outils-voiture');
      await page.waitForSelector('#ev-nobase', { timeout: 15000 });
      check(!/(^|\n)Base\b/.test(await page.locator('#ev-result table').innerText()), '#1035 : voiture, Base reste dans le tableau à 18 kVA');
      await go(page, 'outils-offres');
      await page.selectOption('[data-set=simKva]', { index: 0 });
      await page.waitForSelector('#market-form', { timeout: 15000 });
      await type({ weekHp: '0,23' });
      await page.waitForSelector('#market-result', { timeout: 15000 });
      const dear = await page.locator('#market-result').innerText();
      check(/aurait coûté .*(moins|plus|autant)/.test(dear), `#798 : ${dear}`);
      // the sentence agrees with the table: « moins » when the offer is above peak / off-peak in the list
      const names = await page.locator('#market-card table tbody tr td:first-child, #market-card table tbody tr th').allInnerTexts();
      const cheaper = names.indexOf('Fictive') < names.indexOf('Heures pleines / creuses');
      check(names.includes('Fictive') && dear.includes(cheaper ? 'moins' : 'plus'), `#798 : « ${dear} » contredit le tableau (${names.join(', ')})`);
      check((await page.locator('#market-card table tbody tr').count()) === 4, '#798 : les quatre offres ne sont pas dans le tableau');
      const note = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('offre-marche')).map((k) => localStorage.getItem(k)));
      check(note.length === 1 && !/Fictive|0\.23/.test(note[0]), '#798 : l’offre n’est pas chiffrée sur l’appareil');
      // #1014: the price of a year typed as the one of a month is said, the offer still compared
      check(!/montant d’une année/.test(await page.locator('#market-card').innerText()), '#1014 : un abonnement de 16 € par mois est mis en doute');
      await page.click('#market-form summary');
      await type({ monthly: '198' });
      await page.waitForFunction(() => /montant d’une année/.test(document.getElementById('market-card')?.innerText ?? '') && document.getElementById('market-result'), null, { timeout: 15000 }).catch(() => check(false, '#1014 : un abonnement de 198 € par mois n’est pas signalé'));
      await page.click('#market-form summary');
      await page.click('#market-clear');
      await page.waitForFunction(() => !document.getElementById('market-result') && !Object.keys(localStorage).some((k) => k.includes('offre-marche')), null, { timeout: 15000 }).catch(() => check(false, '#798 : l’offre effacée reste'));
    }
    // #942, #903: on paper. A sticky header or first column keeps no screen grey on the white
    // sheet, and the keys of a legend, which are backgrounds, are printed with their colour
    {
      // the tab bar is not printed: each screen is reached first, then seen as paper
      const paper = async (key) => {
        await page.emulateMedia({ media: 'screen' });
        await go(page, key);
        await ready(page);
        await page.emulateMedia({ media: 'print' });
      };
      try {
        await paper('pieces');
        const cells = await page.evaluate(() => {
          const paper = getComputedStyle(document.body).backgroundColor;
          return [...document.querySelectorAll('#view .table-wrap :is(th, td:first-child)')].filter((c) => !['rgba(0, 0, 0, 0)', paper].includes(getComputedStyle(c).backgroundColor)).length;
        });
        check(cells === 0, `#942 : à l'impression, ${cells} cellule(s) de tableau gardent un fond d'écran sur le papier`);
        await paper('rapport');
        await page.waitForSelector('#report-pmax table', { state: 'attached', timeout: 15000 });
        const cut = await page.evaluate(() => [...document.querySelectorAll('#view .table-wrap')].filter((t) => [...t.querySelectorAll('tr')].at(-1).getBoundingClientRect().bottom > t.getBoundingClientRect().bottom + 1).map((t) => t.previousElementSibling?.textContent?.slice(0, 40)));
        check(cut.length === 0, `à l'impression, des lignes de tableau manquent sur le papier (${cut.join(' | ')})`);
        await paper('accueil');
        const keys = await page.evaluate(() => [...document.querySelectorAll('#view .legend i')].map((i) => getComputedStyle(i).printColorAdjust));
        check(keys.length > 0 && keys.every((k) => k === 'exact'), `#903 : à l'impression, les clés de légende ne gardent pas leur couleur (print-color-adjust : ${[...new Set(keys)].join(', ') || 'aucune clé'})`);
        const strip = await page.evaluate(() => getComputedStyle(document.querySelector('.month-strip-block')).breakInside);
        check(strip === 'avoid', `#903 : le mois en bandes peut être coupé entre deux feuilles (break-inside : ${strip})`);
      } finally {
        await page.emulateMedia({ media: 'screen' });
      }
    }
    // #919: the focus ring of a row of a list is whole: no side cut by the frame that clips the list
    {
      await go(page, 'pieces');
      await ready(page);
      // by the keyboard: a ring is drawn for a focus that came from it only
      const rows = page.locator('#view .list a.row');
      await rows.first().focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const cut = [];
      let seen = 0;
      for (let i = 0, n = await rows.count(); i < n; i++) {
        const r = await page.evaluate(() => {
          const row = document.activeElement;
          if (!row?.matches('.list a.row')) return null;
          const s = getComputedStyle(row);
          if (s.outlineStyle === 'none') return { ring: false, text: row.textContent.trim().slice(0, 30) };
          const grow = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
          const r = row.getBoundingClientRect();
          for (let p = row.parentElement; p && p.id !== 'view'; p = p.parentElement) {
            if (getComputedStyle(p).overflow === 'visible') continue;
            const b = p.getBoundingClientRect();
            return { ring: true, cut: r.left - grow < b.left - 0.5 || r.right + grow > b.right + 0.5 || r.top - grow < b.top - 0.5 || r.bottom + grow > b.bottom + 0.5, text: row.textContent.trim().slice(0, 30) };
          }
          return { ring: true, cut: false };
        });
        if (!r) break;
        seen++;
        if (!r.ring || r.cut) cut.push(r.text);
        await page.keyboard.press('Tab');
      }
      check(seen > 3, `#919 : ${seen} ligne(s) de liste atteinte(s) au clavier sur Pièces`);
      check(cut.length === 0, `#919 : l'anneau de focus de ${cut.length} ligne(s) de liste est rogné par le cadre de la liste, ou absent (${cut.slice(0, 2).join(' ; ')})`);
    }
    // #926, #932: one marker says « this opens » (the chevron of the sprite, never the native
    // triangle beside it), and a group of choices keeps no native groove
    {
      const marks = async (key, sel) => {
        await go(page, key);
        await ready(page);
        return page.evaluate((sel) => [...document.querySelectorAll(sel)].map((s) => ({ native: getComputedStyle(s).listStyleType !== 'none', chevron: getComputedStyle(s, '::before').maskImage !== 'none' })), sel);
      };
      for (const [key, sel, what] of [['confort-fenetres', '#windows-card > details > summary', '« Méthode » (#926)'], ['etat', '#view .incident-month > summary', 'un mois du journal des incidents (#932)']]) {
        const m = await marks(key, sel);
        check(m.length > 0 && m.every((x) => !x.native && x.chevron), `${what} : ${m.length} repli(s), dont ${m.filter((x) => x.native || !x.chevron).length} avec le triangle natif ou sans le chevron`);
      }
      await go(page, 'confort-niveau-inferieur');
      await ready(page);
      const groove = await page.evaluate(() => [...document.querySelectorAll('#view fieldset.lower-rooms')].map((f) => getComputedStyle(f).borderTopStyle));
      check(groove.length > 0 && groove.every((g) => g !== 'groove'), `#926 : le groupe « Pièces chauffées du niveau inférieur » garde le bord natif (${groove.join(', ') || 'groupe absent'})`);
    }
    // #887: two pages were titled « Chauffe-eau »: the row of Pièces, which shows a cost, leads to
    // the page that has it (the room's), and the page of the hours has its own title and a way back
    await go(page, 'pieces');
    const waterRow = page.locator('#view ul[aria-label=Appareils] a.row').first();
    const waterHref = (await waterRow.getAttribute('href')) ?? '';
    check(/^#piece-/.test(waterHref), `#887 : la ligne du chauffe-eau dans Pièces mène à « ${waterHref} », pas à sa fiche`);
    if (/^#piece-/.test(waterHref)) {
      await go(page, waterHref.slice(1));
      const sheet = (await page.locator('#page-title').innerText()).trim();
      check(/€/.test(await page.locator('#view').innerText()), '#887 : la fiche du chauffe-eau ne montre pas de coût');
      check((await page.locator('#view a[href="#chauffe-eau"]').count()) === 1, '#887 : la fiche du chauffe-eau ne mène pas à ses heures de chauffe');
      await go(page, 'chauffe-eau');
      const hours = (await page.locator('#page-title').innerText()).trim();
      check(hours !== sheet, `#887 : deux pages portent le titre « ${hours} »`);
      check((await page.locator(`#view a[href="${waterHref}"]`).count()) === 1, '#887 : la page des heures du chauffe-eau ne renvoie pas à sa fiche (coût, période)');
    }
    await go(page, 'etat');
    // #888: the pill « à vérifier » of the header leads here: the top of the page says what to do
    // and links to the room out of reach (it was said on the room's page only)
    const todo = page.locator('#etat-todo a[href^="#piece-"]');
    check((await todo.count()) === 1, `#888 : État des données ne dit pas quoi faire pour la pièce hors ligne (${await todo.count()} lien vers une pièce en tête)`);
    if (await todo.count()) {
      const box = await todo.first().boundingBox();
      check(!!box && box.y < 844, `#888 : le lien vers la pièce hors ligne n'est pas sur le premier écran (y = ${Math.round(box?.y ?? -1)})`);
      check(/hors ligne/.test(await page.locator('#etat-todo').innerText()), '#888 : la consigne ne dit pas que la pièce est hors ligne');
    }
    await checkHeight(page, 'etat', 'iphone');
    // « Je pars »: a longer absence saves more, crossed dates are said, the room out of reach is
    // named, and nothing of an empty home is written on the device
    const kept = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
    await page.evaluate(() => void (location.hash = '#outils-depart'));
    await page.waitForSelector('#dep-total');
    const before = await kept();
    const total = async () => Number((await page.locator('#dep-total').innerText()).replace(/[\s\u00a0\u202f]/g, '').match(/\d+/)?.[0] ?? 0);
    const week = await total();
    const from = await page.locator('#dep-from').inputValue();
    const later = (n) => new Date(Date.parse(from) + n * 86400000).toISOString().slice(0, 10);
    await page.locator('#dep-to').fill(later(21));
    const long = await total();
    check(long > week, `« Je pars » : trois semaines (${long} €) ne rapportent pas plus qu'une (${week} €)`);
    // m-2 (v3.2): one night away has nothing to gain: no advice to cut the water heater, amounts with a unit
    const tankStep = page.locator('.dep-steps li:visible', { hasText: 'chauffe-eau' });
    check((await tankStep.count()) === 1, '« Je pars » : trois semaines, pas de conseil sur le chauffe-eau');
    await page.locator('#dep-to').fill(later(1));
    const night = (await page.locator('#dep-result').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    check((await tankStep.count()) === 0, '« Je pars », une nuit : conseil de couper le chauffe-eau alors qu’il n’y a rien à gagner');
    check((night.match(/≈ 0 kWh/g) ?? []).length === 2, `« Je pars », une nuit : montants sans unité (« ${night.replace(/\s+/g, ' ')} »)`);
    await page.locator('#dep-to').fill(later(-2));
    check(/retour après le départ/.test(await page.locator('#dep-result').innerText()), '« Je pars » : un retour avant le départ n’est pas dit');
    check(/Radiateur arrêté\s: \S/.test(await page.locator('#dep-frost').innerText()), '« Je pars » : la pièce au poêle, sans radiateur, n’est pas signalée pour le gel');
    check(/hors ligne\s: \S/.test(await page.locator('.dep-steps').innerText()), '« Je pars » : la pièce hors ligne n’est pas nommée');
    const after = await kept();
    check(after === before && !after.includes(later(21)), '« Je pars » : des dates d’absence sont écrites sur l’appareil');
  }

  // #311 / #302: Accueil holds in 3 iPhone screens; one period for the screen, each comparison named
  progress('accueil');
  {
    await go(page, 'accueil');
    await checkHeight(page, 'accueil', 'iphone');
    // #1195: the demo's month is « comme d'habitude »: a saving made in the cold is laid out here (a title
    // on two lines, the sentence of the colder room where home.ts writes it), then put back
    await page.evaluate(() => {
      const title = document.querySelector('#verdict-title');
      title.dataset.was = title.textContent;
      title.textContent = "3 € de moins que d'habitude";
      const room = Object.assign(document.createElement('a'), { className: 'link', href: '#pieces', textContent: 'Chambre parentale' });
      const said = Object.assign(document.createElement('span'), { id: 'verdict-cold' });
      said.append('Plus froid : ', room, ', 128\u00a0h sous 19\u00a0°C (12\u00a0h l’an dernier).');
      document.querySelector('.verdict .verdict-link').before(' ', said);
    });
    await checkHeight(page, 'accueil', 'iphone');
    await page.evaluate(() => {
      const title = document.querySelector('#verdict-title');
      title.textContent = title.dataset.was;
      delete title.dataset.was;
      document.querySelector('#verdict-cold').remove();
    });
    // D139, « le mois en bandes »: the columns add up to the amount the verdict says (the stove's
    // wood counts for what it cost, not at the price of electricity)
    const strip = await page.evaluate(() => ({
      total: Number(document.querySelector('.verdict .month-strip')?.getAttribute('data-total')),
      said: Number((document.querySelector('.verdict-sub b')?.textContent ?? '').replace(/[^\d,]/g, '').replace(',', '.')),
    }));
    check(Math.abs(strip.total - strip.said) <= 0.5, `accueil : les colonnes du mois totalisent ${strip.total} pour ${strip.said} dit par le verdict`);
    // #554: the margin found under the 3 screens without removing anything, in the CI's wide font
    // (DejaVu Sans, A6): « Comparer les offres » ends the sentence of the tariff alert's amount
    // (its actions hold on one line), the link to the Historique holds on one line, and the AI
    // summary ends with a link like the other cards instead of a button
    const dejavu = await page.addStyleTag({ content: 'html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    const gained = await page.evaluate(() => {
      const oneLine = (el) => !!el && el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) * 1.5;
      return {
        // D140: the new tariff is a row of « À faire », to the comparison of the offers
        'tarif : une ligne de « À faire » vers les offres': !!document.querySelector('#todo .list a.row[href="#outils-offres"]'),
        'lien vers l’Historique sur une ligne': oneLine(document.querySelector('#thread-card .card-foot a')),
        'analyse du mois : un lien en pied de carte': !!document.querySelector('#insight-card .card-foot a[href="#outils-analyse"]') && !document.querySelector('#insight-card .btn'),
      };
    });
    for (const [what, ok] of Object.entries(gained)) check(ok, `#554 : Accueil (iPhone 13, DejaVu Sans) : ${what}, non`);
    await dejavu.evaluate((s) => s.remove());
    const tiles = await page.locator('.home-tiles').innerText();
    check(/Par rapport à nov\. \d{4} au \d+\s+[−+]?\d+\s%/.test(tiles), `#302 : tuile du mois sans sa référence nommée (« ${tiles.replace(/\s+/g, ' ').slice(0, 200)} »)`);
    const verdictText = await page.locator('.verdict').innerText();
    check(/attendus à météo comparable/.test(verdictText), '#302 : verdict sans sa référence');
    // #433: the demo's Cuisine is heated by a stove, with three fictitious purchases: the verdict
    // compares the heating electricity + wood, and says so
    check(/\d\s€ d’électricité \+ bois \(\d+\skWh\)/.test(verdictText), `#433 : verdict sans « électricité + bois » (« ${verdictText.replace(/\s+/g, ' ').slice(0, 160)} »)`);
    check(!/N-1/.test(await page.locator('#view').innerText()), '#302 : « N-1 » encore affiché');
    for (const [p, want] of [['season', /^Saison de chauffe/], ['12m', /^12 derniers mois/], ['year', /^Année \d{4}/], ['month', /^[A-Z][a-zéû]+ \d{4}, du 1er au/]]) {
      await page.click(`.periodbar [data-value="${p}"]`);
      await ready(page);
      const scope = await page.locator('.periodbar .scope').innerText();
      check(want.test(scope) && /hors abonnement/.test(scope), `#311 : ligne « ce qui est compté » inattendue pour ${p} (« ${scope} »)`);
      check((await page.locator('#thread-card .thread-bars span').count()) >= 7, `#884 : fil des jours absent pour ${p}`);
    }
    const cut = await tileAmounts(page);
    check(!cut.length, `#311 : montant de tuile coupé (iPhone 13) → ${cut.join(', ')}`);
    await audit(page, 'accueil');
  }

  // #749 (D116, proposée) : one amount for « ce mois » on the first screen (390 × 844) — the
  // verdict said « 26 € d’électricité + bois », the month tile « 24 € », the gauge « 0 € ». Every
  // euro amount PAINTED on the first screen (elementFromPoint at the centre of its own box, under
  // nothing, inside the window) is read, except those that are not a total of the month: a gap
  // (« 1 € de moins »), the expected amount (« 27 € attendus », « attendu au 8 nov. : 27 € »), the
  // projection (« ≈ »), and the tiles of another period (« Depuis le 1er janvier »). What is left
  // must be one value. The month period is shown (the Accueil opens on it).
  progress('accueil : un montant pour « ce mois »');
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} #749: ${e.message}`));
    await p.goto(base);
    await p.click('#demo');
    await ready(p, 60000);
    await go(p, 'accueil');
    check((await p.locator('.periodbar [data-value=month][aria-checked=true]').count()) === 1, '#749 : l’Accueil ne s’ouvre pas sur « Mois »');
    const read = () =>
      p.evaluate(() => {
        const out = [];
        const AMOUNT = /(?:^|[^\d])(\d{1,3}(?:[\s  ]\d{3})*(?:,\d+)?)[\s  ]?€/g;
        const walker = document.createTreeWalker(document.getElementById('view'), NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = n.textContent;
          const kpi = n.parentElement.closest('.kpi');
          if (kpi && !/^Ce mois-ci/.test(kpi.querySelector('.t-tile')?.textContent ?? '')) continue; // another period
          for (const m of text.matchAll(AMOUNT)) {
            const start = m.index + m[0].indexOf(m[1]);
            const end = m.index + m[0].length;
            const before = text.slice(Math.max(0, start - 30), start);
            const after = text.slice(end, end + 15);
            if (/^\s*(de moins|de plus|attendu)/.test(after) || /(attendu[^:]*:\s*|≈\s*)$/.test(before)) continue; // gap, expected, projection
            const range = document.createRange();
            range.setStart(n, start);
            range.setEnd(n, end);
            const painted = [...range.getClientRects()].some((r) => {
              if (r.width < 1 || r.top < 0 || r.bottom > innerHeight) return false;
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return !!hit && (hit === n.parentElement || n.parentElement.contains(hit) || hit.contains(n.parentElement));
            });
            if (painted) out.push(`${m[1].replace(/[\s  ]/g, '')} €`);
          }
        }
        return out;
      });
    let seen = [];
    for (let i = 0; i < 20; i++) {
      seen = await read();
      if (new Set(seen).size === 1) break;
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    }
    check(new Set(seen).size === 1, `#749 : « ce mois » écrit avec ${new Set(seen).size} montants différents sur le premier écran (390 × 844) : ${seen.join(', ') || 'aucun'}`);
    // #886: on « Année » too, one total since 1 January and one year-end estimate on the screen: the
    // tiles take the scope of the verdict (it said 838 € above « Depuis le 1er janvier 891 € »)
    await p.click('.periodbar [data-value=year]');
    await ready(p);
    const amount = (t) => (/(\d[\d\s\u00a0\u202f]*)\s?€/.exec(t ?? '')?.[1] ?? '').replace(/[\s\u00a0\u202f]/g, '');
    const verdict = (await p.locator('.verdict').innerText()).replace(/\s+/g, ' ');
    const spentYear = amount(/(\d[\d\s\u00a0\u202f]*\s?€) d.électricité/.exec(verdict)?.[1]);
    const endYear = amount(/fin d.année ≈\s(\d[\d\s\u00a0\u202f]*\s?€)/.exec(verdict)?.[1]);
    // D165: the tile of the period shown says its change on last year, never the amount a second time;
    // the amount of the tile is read with another period
    const yearTile = await p.locator('.home-tiles .kpi').nth(1).innerText();
    check(/^Par rapport à \d{4} à date\s+[−+]?\d+\s%/.test(yearTile) && !/€/.test(yearTile), `D165 : tuile de l'année affichée (« ${yearTile.replace(/\s+/g, ' ')} »)`);
    await p.click('.periodbar [data-value=month]');
    await ready(p);
    const ytdTile = amount(await p.locator('.home-tiles .kpi-value').nth(1).innerText());
    const shown = await p.locator('.home-tiles .kpi').first().innerText();
    check(!/€/.test(shown), `D165 : le montant du mois est écrit deux fois (« ${shown.replace(/\s+/g, ' ')} »)`);
    check(!!spentYear && spentYear === ytdTile, `#886 : depuis le 1er janvier, le verdict dit ${spentYear || '?'} € et la tuile ${ytdTile || '?'} €`);
    // #802 (D150): the third tile is the whole bill of the home, another scope, said in its label; the
    // year-end estimate of heating and hot water is then the verdict's alone (one total per scope)
    const billLabel = (await p.locator('#home-bill .t-tile').count()) ? await p.locator('#home-bill .t-tile').innerText() : '';
    check(!!endYear && (await p.locator('#year-end').count()) === 0, `#886 : fin d'année écrite deux fois (verdict ${endYear || '?'} €, et une tuile « Fin d'année estimée » à côté de la facture du logement)`);
    check(/^Facture du logement, .*abonnement compris$/.test(billLabel), `#802 : la tuile de la facture ne dit pas son périmètre dans son libellé (« ${billLabel} »)`);
    await c.close();
  }

  // #746: small accessibility defects of the audit of 02/12/2026, each measured where it was seen.
  progress('#746 : simulateurs à 390 px et 200 %, espacement du texte, résumé, mouvement réduit');
  {
    // (1) the simulators at 390 px and text 200 % (the sweep: 360 px only): no horizontal scroll;
    // Des panneaux solaires scrolled 23 px (a number field sized its two-column grid)
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} #746: ${e.message}`));
    await p.goto(base);
    await p.click('#demo');
    await ready(p, 60000);
    // m-3 (v3.2): the table of the heat pump keeps its « Économie » column on screen at 390 px
    await go(p, 'outils-pac');
    await p.waitForSelector('#hp-result table');
    const hidden = await p.evaluate(() => {
      const wrap = document.querySelector('#hp-result .table-wrap');
      const card = document.getElementById('hp-card').getBoundingClientRect();
      const out = [...wrap.querySelectorAll('td')].filter((td) => td.getBoundingClientRect().right > card.right + 0.5).length;
      return { out, scroll: wrap.scrollWidth - wrap.clientWidth };
    });
    check(!hidden.out && hidden.scroll <= 0, `m-3 : pompe à chaleur à 390 px, ${hidden.out} cellules hors de la carte, le tableau défile de ${hidden.scroll} px`);
    await p.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    for (const tool of ['solaire', 'voiture', 'pac', 'thermodynamique', 'consigne', 'teletravail', 'depart', 'offres']) {
      await go(p, `outils-${tool}`);
      let over = 0;
      for (let i = 0; i < 20; i++) {
        over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (over <= 0) break;
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      }
      check(over <= 0, `#746 : outils-${tool} défile de ${over} px en largeur à 390 px et texte 200 %`);
    }
    await c.close();
  }
  {
    // (2) WCAG 1.4.12: with the text spacing of the criterion, no text of ⚙ Contrat et prix is
    // cut by its own box (a legend hidden in 1 px was, « Mon contrat et mes prix »)
    const c = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const p = await c.newPage();
    await p.goto(base);
    await p.click('#demo');
    await ready(p, 60000);
    await go(p, 'parametres-contrat');
    await p.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }' });
    let cut = [];
    for (let i = 0; i < 20; i++) {
      cut = await p.evaluate(() =>
        [...document.querySelectorAll('#prices-card legend, #prices-card h2, #prices-card h3, #prices-card label, #prices-card p')]
          .map((e) => {
            // the box of its laid-out text against its own box (heights are measured by
            // measureHeight only, hauteurs-limites.test.ts: a range here, not the element's scroll)
            const range = document.createRange();
            range.selectNodeContents(e);
            const [t, b] = [range.getBoundingClientRect(), e.getBoundingClientRect()];
            const out = e.getClientRects().length && t.width > 0 && (t.left < b.left - 1 || t.right > b.right + 1 || t.top < b.top - 1 || t.bottom > b.bottom + 1);
            return out ? `${e.tagName.toLowerCase()} « ${e.textContent.trim().slice(0, 30)} » (${Math.round(t.width)}×${Math.round(t.height)} dans ${Math.round(b.width)}×${Math.round(b.height)})` : '';
          })
          .filter(Boolean),
      );
      if (!cut.length) break;
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    }
    check(!cut.length, `#746 : espacement du texte (1.4.12), coupé dans ⚙ Contrat et prix : ${cut.join(' ; ')}`);
    // the form keeps its name (the card's title) for a screen reader
    check((await p.locator('#prices-card fieldset.prices').getAttribute('aria-labelledby')) === 'prices-title' && (await p.locator('#prices-title').count()) === 1, '#746 : le formulaire des prix a perdu son nom');
    await c.close();
  }
  {
    // #964: each period of the contract is a named group and each of its fields has a visible
    // label; #965: the table of the shared contract does not scroll sideways on a phone
    for (const big of [false, true]) {
      const at = big ? ', texte 200 %' : '';
      const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      const p = await c.newPage();
      await p.goto(base);
      await p.click('#demo');
      await ready(p, 60000);
      await go(p, 'parametres-contrat');
      if (big) await p.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      const seen = await p.evaluate(() => {
        const rows = [...document.querySelectorAll('#prices-card .contract-row')];
        const fields = rows.flatMap((r) => [...r.querySelectorAll('input, select')]);
        const named = (r) => r.getAttribute('role') === 'group' && document.getElementById(r.getAttribute('aria-labelledby') ?? '')?.getClientRects().length;
        const labelled = (f) => [...(f.labels ?? [])].some((l) => l.getClientRects().length && l.firstChild?.textContent.trim());
        const wrap = document.querySelector('#contract-share table')?.closest('.table-wrap');
        return {
          rows: rows.length,
          fields: fields.length,
          unnamed: rows.filter((r) => !named(r)).length,
          bare: fields.filter((f) => !labelled(f)).length,
          table: !!wrap,
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          out: [...document.querySelectorAll('#prices-card :is(.contract-row *, .hint)')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth).length,
          small: fields.filter((f) => (f.matches('input') && parseFloat(getComputedStyle(f).fontSize) < 16) || getComputedStyle(f).color !== getComputedStyle(document.body).color).length,
          scrolls: wrap ? Math.max(0, wrap.scrollWidth - wrap.clientWidth, document.querySelector('#contract-share table').getBoundingClientRect().right - document.getElementById('view').getBoundingClientRect().right) : 0,
        };
      });
      check(seen.rows > 1 && seen.fields === seen.rows * 3 && seen.table, `#964 : périodes du contrat ou tableau partagé non mesurés (${JSON.stringify(seen)})`);
      check(!seen.unnamed && !seen.bare, `#964${at} : ${seen.unnamed} période(s) sans titre, ${seen.bare} champ(s) sans étiquette visible`);
      check(seen.over <= 0 && !seen.out, `#964${at} : l'écran Contrat déborde de ${seen.over} px, ${seen.out} élément(s) hors de l'écran`);
      check(!seen.small, `#964${at} : ${seen.small} valeur(s) saisie(s) sous 16 px ou en gris d'étiquette`);
      if (!big) {
        // #981: a date typed one digit at a time is the date saved; the period that changes place
        // keeps the focus and says its new number
        const dates = () => p.evaluate(() => [...document.querySelectorAll('[data-contract][data-field=from]')].map((f) => f.value));
        const typeDate = async (i, digits, flip = null) => {
          await p.focus(`[data-contract="${i}"][data-field="from"]`);
          await p.click(`[data-contract="${i}"][data-field="from"]`, { position: { x: 14, y: 22 } });
          for (const [k, d] of [...digits].entries()) {
            // #990: the system turns dark (at sunset) in the middle of the typing
            if (k === 3 && flip) await p.emulateMedia({ colorScheme: flip });
            await p.keyboard.press(d);
            await turn(p); // typed slowly: what a digit starts has run before the next one
          }
          await p.keyboard.press('Tab');
          await p.keyboard.press('Tab');
          await settled(p);
        };
        // WebKit on Linux takes no digit in a date field (its value stayed the one of the demo, CI of
        // 27/12): typing is measured in Chromium only, and Safari's own field is not covered
        if (BROWSER === 'webkit') progress('#981 : date tapée non mesurée (champ sans saisie au clavier)');
        else {
          const before = await dates();
          await typeDate(1, '11162023', 'dark');
          check((await dates())[1] === '2023-11-16', `#990 : le thème du système change pendant la frappe, 16/11/2023 devient ${(await dates())[1]}`);
          await p.emulateMedia({ colorScheme: 'light' });
          await typeDate(1, '11152023'); // the browser of the test types month first
          check((await dates())[1] === '2023-11-15', `#981 : 15/11/2023 tapé chiffre à chiffre devient ${(await dates())[1]}`);
          // left on a year that is not whole, the date goes back to the one before, and it is said
          await typeDate(1, '120502');
          const back = await p.evaluate(() => ({ note: document.querySelector('.contract-back')?.textContent.replace(/\s/g, ' ') ?? '', said: document.getElementById('sr-status').textContent.replace(/\s/g, ' ') }));
          check((await dates()).join() === `${before[0]},2023-11-15` && /reste au 15 novembre 2023/.test(back.note) && back.note === back.said, `#990 : date incomplète, ${await dates()} (${JSON.stringify(back)})`);
          // the press or the Tab that leaves an incomplete date still acts (the redraw at once lost it)
          const half = async () => {
            await p.focus('[data-contract="1"][data-field="from"]');
            await p.click('[data-contract="1"][data-field="from"]', { position: { x: 14, y: 22 } });
            for (const d of '120502') await p.keyboard.press(d);
          };
          // #1011: closed in the middle of the typing, the device keeps the contract of before
          await half();
          const closed = await p.evaluate(() => {
            window.dispatchEvent(new Event('pagehide'));
            return Object.values(localStorage).filter((v) => v.includes('"contracts"')).join();
          });
          check(closed.includes('2023-11-15') && !closed.includes('-12-05'), `#1011 : fermée en pleine frappe, l'appli garde ${closed.match(/"from":"[^"]+"/g)}`);
          await p.keyboard.press('Tab');
          await p.keyboard.press('Tab');
          await settled(p);
          await half();
          await p.keyboard.press('Tab');
          await p.keyboard.press('Tab');
          await settled(p);
          check((await p.evaluate(() => document.activeElement?.dataset.contract)) === '1', '#990 : Tab après une date incomplète perd le focus');
          await half();
          // held while what the press starts runs: a redraw then would take the button away
          const add = await p.locator('#contract-add').boundingBox();
          await p.mouse.move(add.x + 20, add.y + add.height / 2);
          await p.mouse.down();
          await turn(p);
          await p.mouse.up();
          await settled(p);
          check((await dates()).length === 3 && (await dates()).includes('2023-11-15'), `#990 : le clic après une date incomplète est perdu (${await dates()})`);
          await p.click('[data-contract-del="2"]');
          await typeDate(0, '01012024');
          const moved = await p.evaluate(() => ({ row: document.activeElement?.dataset.contract, said: document.getElementById('sr-status').textContent }));
          check((await dates()).join() === '2023-11-15,2024-01-01', `#981 : périodes mal rangées après un changement d'ordre : ${await dates()}`);
          // #1011: put aside then brought back (page cache) while the day typed had changed the order:
          // the end of the typing goes to the same period, not to its neighbour
          await typeDate(1, '12012023');
          await p.focus('[data-contract="1"][data-field="from"]');
          await p.click('[data-contract="1"][data-field="from"]', { position: { x: 14, y: 22 } });
          for (const d of '01012') await p.keyboard.press(d);
          await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
          for (const d of '025') await p.keyboard.press(d);
          await p.keyboard.press('Tab');
          await p.keyboard.press('Tab');
          await settled(p);
          check((await dates()).join() === '2023-11-15,2025-01-01', `#1011 : retour après une mise de côté, les périodes deviennent ${await dates()}`);
          await typeDate(1, '01012024');
          check(moved.row === '1' && /période 2/.test(moved.said), `#981 : le focus ne suit pas la période déplacée (${JSON.stringify(moved)})`);
          // back by Shift+Tab from the date: still on the period typed, never on the ✕ of the other one;
          // and the first click after a date acts (the redraw took its target away)
          await p.focus('[data-contract="1"][data-field="from"]');
          await p.click('[data-contract="1"][data-field="from"]', { position: { x: 14, y: 22 } });
          for (const d of '01012023') await p.keyboard.press(d);
          for (let i = 0; i < 3; i++) await p.keyboard.press('Shift+Tab'); // year, day, month, then out
          await settled(p);
          const behind = await p.evaluate(() => [document.activeElement?.dataset.contract, document.activeElement?.dataset.contractDel]);
          check(behind.includes('0') && !behind.includes('1'), `#981 : Maj+Tab laisse le focus sur l'autre période (${behind})`);
          await p.click('[data-contract="0"][data-field="from"]', { position: { x: 14, y: 22 } });
          for (const d of '01012025') await p.keyboard.press(d);
          const button = await p.locator('#contract-add').boundingBox();
          await p.mouse.move(button.x + 20, button.y + button.height / 2);
          await p.mouse.down();
          await turn(p);
          await p.mouse.up();
          await settled(p);
          check((await dates()).length === 3, '#981 : le premier clic après une date tapée est perdu');
          await p.click('[data-contract-del="2"]');
          await typeDate(1, '01012024');
          await typeDate(1, before[0].slice(5, 7) + before[0].slice(8) + before[0].slice(0, 4));
        }
        // #983: the first stop of the Tab key goes to the content
        await p.evaluate(() => document.activeElement?.blur());
        await p.click('.home-name');
        await p.evaluate(() => { window.getSelection()?.removeAllRanges(); document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex'); });
        await p.keyboard.press('Tab');
        const skip = await p.evaluate(() => ({ text: document.activeElement?.textContent, seen: (document.activeElement?.getBoundingClientRect().height ?? 0) >= 44 }));
        const at0 = p.url();
        await p.keyboard.press('Enter');
        const landed = await p.evaluate(() => document.activeElement?.tagName);
        check(skip.text === 'Aller au contenu' && skip.seen && landed === 'MAIN' && p.url() === at0, `#983 : lien « Aller au contenu » ${JSON.stringify(skip)}, arrivée ${landed}`);
        // the focus follows what is added and removed, never back to the top of the page
        const at2 = () => p.evaluate(() => document.activeElement?.dataset.contractDel ?? document.activeElement?.dataset.contract ?? document.activeElement?.id ?? '');
        await p.click('#contract-add');
        check((await at2()) === String(seen.rows), `#964 : après l'ajout, le focus est sur « ${await at2()} », pas sur la nouvelle période`);
        await p.click(`[data-contract-del="${seen.rows}"]`);
        check((await at2()) === String(seen.rows - 1), `#964 : après la suppression de la dernière période, le focus est sur « ${await at2()} », pas sur la croix d'avant`);
        check(/supprimée/.test(await p.locator('#sr-status').textContent()), '#964 : la suppression n’est pas annoncée');
        for (let i = seen.rows - 1; i > 0; i--) await p.click(`[data-contract-del="${i}"]`);
        check((await at2()) === 'contract-add', `#964 : après la suppression de la seule croix, le focus est sur « ${await at2()} »`);
      }
      check(seen.scrolls <= 1, `#965${at} : le tableau du contrat partagé défile de ${Math.round(seen.scrolls)} px`);
      await c.close();
    }
  }
  {
    // #884: the Accueil has no canvas chart any more (the thread of days is plain HTML): the sample
    // charts are those of the Historique: « Hiver contre hiver » for the motion (it animates), « Consommation
    // en détail » for the summary (its ends are months of two years).
    // (3) the summary of the chart says the year at both ends, never « nov.. »; (4)
    // WCAG 2.3.3: with reduced motion asked, the chart is drawn still (one image from its first
    // frame), and it does move without (else this check could not fail)
    const drawn = async (reducedMotion) => {
      const c = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, reducedMotion, serviceWorkers: 'block' });
      const p = await c.newPage();
      await p.goto(base);
      await p.click('#demo');
      await ready(p, 60000);
      await go(p, 'parametres');
      // the chart drawn anew: every frame of the canvas for about 1.5 s (animations last 300 ms)
      const seen = await p.evaluate(
        () =>
          new Promise((resolve) => {
            const out = [];
            let n = 0;
            const tick = () => {
              const canvas = document.querySelector('#cmp-chart canvas');
              if (canvas?.width) out.push(canvas.toDataURL());
              if (++n < 90) requestAnimationFrame(tick);
              else resolve(out);
            };
            location.hash = '#historique';
            requestAnimationFrame(tick);
          }),
      );
      const said = await p.locator('#main-chart').getAttribute('aria-label');
      await c.close();
      return { images: new Set(seen).size, painted: seen.length, said };
    };
    const moving = await drawn('no-preference');
    const still = await drawn('reduce');
    check(moving.images > 3, `#746 : le graphique de l’Historique ne s’anime pas sans « mouvement réduit » (${moving.images} images) : la mesure ne peut pas échouer`);
    check(still.painted > 10 && still.images === 1, `#746 : « mouvement réduit » demandé, le graphique de l’Historique s’anime encore (${still.images} images différentes)`);
    check(!/\.\./.test(still.said ?? '') && /, de \S+ \d{4} à \S+ \d{4}\./.test(still.said ?? ''), `#746 : résumé du graphique de l’Historique sans l’année ou à deux points : « ${(still.said ?? '').slice(0, 90)} »`);
  }

  // #386: Historique holds in 4 iPhone screens, one question per page, no technical term left
  progress('historique');
  {
    await go(page, 'historique');
    await checkHeight(page, 'historique', 'iphone');
    const subs = await page.locator('#history-more a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    check(subs.length >= 5, `#386 : « Pour aller plus loin » n'a que ${subs.length} sous-pages`);
    for (const route of ['historique', ...subs.map((s) => s.slice(1))]) {
      await go(page, route);
      const text = await page.locator('#view').innerText();
      const jargon = text.match(/\bDJU\b|\b[Pp]entes?\b|[Ss]ignature|\bsuspect\b|\bseuil\b/g);
      check(!jargon, `#386 : terme technique visible dans ${route} → ${[...new Set(jargon ?? [])].join(', ')}`);
      // #299 / #301: every card of the page says its period and what it counts
      const cards = await page.locator('#view section.card:not(#history-more)').evaluateAll((cs) =>
        cs.filter((c) => c.querySelector('.chart, table')).map((c) => [c.querySelector('h2')?.textContent ?? '?', !!c.querySelector('.card-period'), !!c.querySelector('.counted')]),
      );
      for (const [title, period, counted] of cards) check(period && counted, `#299/#301 : ${route} « ${title} » sans ${period ? '' : 'période '}${counted ? '' : '« Compté : »'}`);
    }
    // #466: every total read as « the heating » says what it counts, with the words of the
    // Accueil's scope line (countedWhat): « Hiver contre hiver » and the month tile of the Accueil,
    // for the whole selection and for the heating alone
    for (const [cat, words] of [['all', 'chauffage et eau chaude'], ['heating', 'chauffage seul']]) {
      await go(page, 'historique');
      await openFilters(page);
      await page.click(`#explore-card [data-set=cat][data-value=${cat}]`);
      await ready(page);
      const figure = await page.locator('.season-tiles + p').innerText();
      check(figure.toLowerCase().startsWith(`${words}\u00a0:`), `#466 : « Hiver contre hiver » ne dit pas « ${words} » (« ${figure} »)`);
      await go(page, 'accueil');
      const scope = await page.locator('.periodbar .scope').innerText();
      const month = await page.locator('.home-tiles .kpi').first().innerText();
      check(scope.toLowerCase().includes(words) && month.includes(words), `#466 : total du mois sans « ${words} » (ligne « ${scope} », tuile « ${month} »)`);
    }
    await go(page, 'historique');
    await openFilters(page);
    await page.click('#explore-card [data-set=cat][data-value=all]');
    await ready(page);
    // #306: « An » only over whole years
    await go(page, 'historique');
    await page.click('#explore-card [data-set=period][data-value="12m"]');
    await ready(page);
    check((await page.locator('#explore-card [data-set=gran][data-value=year]').count()) === 0, '#306 : granularité « An » proposée sur 12 mois glissants');
    await page.click('#explore-card [data-set=period][data-value=all]');
    await ready(page);
    check((await page.locator('#explore-card [data-set=gran][data-value=year]').count()) === 1, '#306 : granularité « An » absente sur « Tout »');
    await page.click('#explore-card [data-set=period][data-value="12m"]');
    await ready(page);
    // #834: outside a yearly period, the folded « Année » list shows no year as chosen (what the closed
    // list paints is its selected option's text), and picking the latest year does choose it
    await openFilters(page);
    const list = page.locator('#explore-card select[data-set=period]');
    const shown = await list.evaluate((s) => {
      const r = s.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { text: s.selectedOptions[0]?.text ?? '', painted: hit === s || s.contains(hit), latest: [...s.options].map((o) => o.value).find(Boolean) };
    });
    check(shown.painted, '#834 : la liste « Année » n’est pas peinte une fois « Filtres » ouvert');
    check(shown.text === 'Choisir', `#834, #926 : sur 12 mois, la liste « Année » montre « ${shown.text} » comme choisie`);
    await list.selectOption(shown.latest);
    await ready(page);
    const chosen = await page.locator(`#explore-card [data-set=period][data-value="${shown.latest}"]`).getAttribute('aria-checked');
    check(chosen === 'true', `#834 : choisir ${shown.latest} dans la liste ne choisit pas l’année (${chosen})`);
    await page.click('#explore-card [data-set=period][data-value="12m"]');
    await ready(page);
    await audit(page, 'historique');
  }

  // #426: Historique also holds in 4 screens on a small Android phone (360 × 800), in the CI's wide
  // font (DejaVu Sans, A6): the iPhone check above left 304 px of margin while 360 px was over.
  progress('historique 360 px');
  {
    const c = await browser.newContext({ ...displayOptions('360', devices), serviceWorkers: 'block' });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(`${BROWSER} historique 360: ${e.message}`));
    await p.goto(base);
    await p.click('#demo');
    await ready(p);
    await p.addStyleTag({ content: 'html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    await go(p, 'historique');
    await checkHeight(p, 'historique', '360');
    // #553: the margin won back: « Comparer » (what the winter card compares) holds on one line of
    // one touch target at 360 px, 100 % text; as a segment its three choices took three lines (142 px)
    const [cmpH, cmpChoices] = await p.evaluate(() => {
      const ctl = document.querySelector('#cmp-card > .card-head')?.nextElementSibling;
      return [ctl?.getBoundingClientRect().height ?? 0, ctl?.querySelectorAll('option, button').length ?? 0];
    });
    check(cmpH > 0 && cmpH <= 56, `#553 : « Comparer » de « Hiver contre hiver » fait ${Math.round(cmpH)} px de haut à 360 px (une ligne : 56 px au plus)`);
    check(cmpChoices === 3, `#553 : « Comparer » propose ${cmpChoices} choix au lieu de 3`);
    await p.screenshot({ path: `${OUT}/${BROWSER}-360-historique.png`, fullPage: true });
    // #498 (D29): Air et confort was the longest page (12,8 screens): now a summary and a list of
    // sub-pages, held under 4 screens like the Historique
    await go(p, 'confort');
    await checkHeight(p, 'confort', '360');
    await c.close();
  }

  // v1.5 figures (#245 #246 #294 #295 #297 #298)
  progress('chiffres v1.5');
  {
    const label = () => page.locator('#cmp-chart').getAttribute('aria-label');
    await go(page, 'historique-annees');
    const totals = await page.locator('#years-card').innerText();
    check(/\*[\s\S]*Évolution de \d{4}\s: \d{4} compte \d+ jours? estimés? ou manquants?/.test(totals), '#297 : évolution annuelle sans mention des jours perdus');
    await go(page, 'historique');
    await page.waitForSelector('#cmp-chart canvas');
    await page.selectOption('select[data-set=compareMode]', 'cumul');
    await ready(page);
    const cumul = (await label()) ?? '';
    check(!/total/.test(cumul) && / kWh au \d+ /.test(cumul), `#295 : résumé du cumul faux (« ${cumul.slice(0, 160)} »)`);
    await page.selectOption('select[data-set=compareMode]', 'season');
    await ready(page);
    check((await page.locator('[data-season]', { hasText: 'en cours' }).count()) === 1, '#298 : pas de puce pour la saison en cours');
    check(/\(en cours\)\s: total [\d\s  ]+\skWh/.test((await label()) ?? ''), '#298 : saison en cours absente du graphique');
    // maquette « Historique » : hiver contre hiver, deux hivers complets chiffrés, à climat égal, l'hiver en cours en pointillé
    check((await page.locator('#cmp-card .season-tiles .kpi').count()) === 2, 'Historique : les deux hivers complets ne sont pas chiffrés');
    check(/à climat égal/.test(await page.locator('#cmp-card').innerText()), 'Historique : pas de comparaison « à climat égal »');
    check((await page.locator('#cmp-legend .legend i.line').count()) === 1, 'Historique : hiver en cours non signalé (pointillé)');
    await page.selectOption('select[data-set=compareMode]', 'monthly');
    await ready(page);
    // #303 : un seul tableau de signature, saison courte « provisoire »
    await go(page, 'historique-froid');
    await page.waitForSelector('#sig-chart canvas');
    // (#743 : les points du graphique dedans − dehors ont leur « Voir les valeurs », pas une droite de signature)
    check((await page.locator('#indoor-sig table').evaluateAll((ts) => ts.filter((t) => !t.closest('[data-values-of]')).length)) === 0, '#303 : deuxième tableau de signature');
    check(/provisoire|en cours/.test(await page.locator('#sig-table').innerText()), '#303 : saison en cours non signalée dans la signature');
    // #305 : résumés chiffrés des graphiques sans série
    for (const [route, id] of [['historique-changements', '#rooms-waterfall'], ['historique-froid', '#sig-chart'], ['historique-calendrier', '#cal-chart']]) {
      await go(page, route);
      await page.waitForSelector(`${id} canvas`);
      const a = (await page.locator(id).getAttribute('aria-label')) ?? '';
      check(/\d/.test(a.split('. ').slice(1).join('. ')), `#305 : ${id} sans résumé chiffré (« ${a.slice(0, 120)} »)`);
    }
    await go(page, 'pieces');
    await page.waitForSelector('#rooms-chart canvas');
    const head = await page.locator('#view table thead').first().innerText();
    // #294, #388: the cold days follow the period of the page, said once by « Compté : » (no winter of their own)
    const counted = await page.locator('#pieces-compare .counted').innerText();
    const card = await page.locator('#pieces-compare').innerText();
    check(
      /Jours à moyenne sous/.test(head) && /^Compté\s: [A-ZÉ].* \d{4}/.test(counted) && /Températures et jours froids\s: mêmes jours que les kWh/.test(card) && !/hiver \d{4}–\d{4}/.test(card),
      `#294 : colonne des jours froids sans définition ni période (« ${head.replace(/\s+/g, ' ')} » / « ${counted} »)`,
    );
    await go(page, 'outils');
    await page.click('#view a[href="#rapport"]');
    await page.waitForSelector('.report .kpis');
    const yr = await page.locator('select[data-set=reportYear] option').first().getAttribute('value');
    await page.selectOption('select[data-set=reportYear]', yr);
    await ready(page);
    const kpis = await page.locator('.report .kpis').innerText();
    check(!/par mois en moyenne/.test(kpis) || /par mois en moyenne sur [\d,]+ mois/.test(kpis), `#246 : moyenne mensuelle de l'année en cours sans période (« ${kpis.replace(/\s+/g, ' ')} »)`);
    await go(page, 'accueil');
  }

  // S-2.3: invoice
  progress('facture');
  await go(page, 'outils-facture');
  await page.waitForSelector('#invoice-card #inv-add', { timeout: 15000 });
  const max = await page.getAttribute('#inv-to', 'max');
  const [from, to] = previousMonth(max);
  await page.fill('#inv-from', from);
  await page.fill('#inv-to', to);
  await page.fill('#inv-amount', '150');
  await page.fill('#inv-kwh', '600');
  await page.click('#inv-add');
  await page.waitForSelector('#invoice-card .invoice-result', { timeout: 10000 }).catch(() => {});
  const inv = await page.locator('#invoice-card').innerText();
  check(/Écart \(facture − appli\)/.test(inv), `facture : tableau de l'écart absent (${inv.slice(0, 200)})`);
  check(/D'où vient l'écart/.test(inv) && /Part du chauffage et de l'eau chaude/.test(inv), 'facture : explication ou périmètre absents');
  check(/Retirer/.test(inv), 'facture : non enregistrée dans la liste');
  await page.locator('#invoice-card').screenshot({ path: `${OUT}/${BROWSER}-facture.png` });
  await audit(page, 'outils-facture');

  // #127: without any surface, the report has no kWh/m²/an mark (checked once the view is ready)
  progress('rapport sans surface');
  await go(page, 'rapport');
  check((await page.locator('#report-dpe').count()) === 0, '#127 : repère kWh/m²/an affiché sans surface saisie');

  // S-6.2: works marker and surfaces
  progress('travaux');
  await go(page, 'parametres-logement');
  await page.waitForSelector('#works-card #works-add', { timeout: 15000 });
  const worksLeak = await leaked(page);
  const y = Number(max.slice(0, 4)) - 1;
  await page.fill('#works-day', `${y}-${max.slice(5, 7)}-01`);
  await page.selectOption('#works-kind', 'isolation');
  await page.fill('#works-label', 'Combles');
  await page.click('#works-add');
  await page.waitForSelector('#works-sig-chart canvas', { timeout: 15000 }).catch(() => errors.push(`${BROWSER}: travaux : signature avant / après absente`));
  await page.waitForSelector('#works-chart canvas', { timeout: 15000 }).catch(() => errors.push(`${BROWSER}: travaux : graphique mensuel absent`));
  let works = await page.locator('#works-card').innerText();
  check(/Avant/.test(works) && /Après/.test(works), 'travaux : lignes avant / après absentes');
  check(/Isolation — Combles/.test(works), 'travaux : marqueur non listé');
  // #476: the demo's Cuisine is heated by a stove with fictitious purchases: the before / after
  // compares the electricity + wood (worksHeat), and says so
  check(/le chauffage \(électricité \+ bois\) a évolué de/.test(works), `#476 : avant / après sans « électricité + bois » (« ${works.slice(0, 300)} »)`);
  // #488: the monthly chart counts the same heating (worksMonthly → worksHeat), and says so
  check(/Chauffage électricité \+ bois par mois/.test(works), `#488 : « Chauffage par mois » sans le bois (« ${works.slice(0, 600)} »)`);
  check(/^Chauffage électricité \+ bois par mois/.test((await page.locator('#works-chart').getAttribute('aria-label')) ?? ''), '#488 : graphique mensuel des travaux sans « électricité + bois » (aria-label)');
  await page.click('#works-surfaces summary');
  const inputs = page.locator('[data-works-surface]');
  const n = await inputs.count();
  for (let i = 0; i < n; i++) {
    await page.locator('[data-works-surface]').nth(i).fill(String(10 + i));
    await page.locator('[data-works-surface]').nth(i).dispatchEvent('change');
    await ready(page);
  }
  await page.waitForFunction(() => /kWh\/m²/.test(document.querySelector('#works-card')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
  // #840: each surface redraws the card and its two charts: the old ones are disposed
  await page.waitForSelector('#works-chart canvas', { timeout: 15000 }).catch(() => {});
  await checkNoLeak(page, 'Travaux', n + 1, worksLeak);
  works = await page.locator('#works-card').innerText();
  check(/kWh\/m²/.test(works), 'travaux : kWh/m² absent après saisie des surfaces');
  // #460: the stove's wood counted in the kWh/m² of the home; the Cuisine (stove) never at 0 kWh/m²
  check(/12 derniers mois\s: [\d,]+\skWh\/m² de chauffage électricité \+ bois/.test(works), `travaux : kWh/m² du logement sans le bois (${works.slice(0, 300)})`);
  check(/Cuisine\t[\d,]+\sm²\t[^\n]*\tchauffée au bois/.test(works), `travaux : la Cuisine (poêle) n'est pas « chauffée au bois » (${works.slice(-500)})`);
  await page.locator('#works-card').screenshot({ path: `${OUT}/${BROWSER}-travaux.png` });
  await audit(page, 'parametres-logement');
  await checkViolations(page, 'parametres-logement');
  await go(page, 'historique-froid');
  const isoM2 = await page.locator('#iso-m2').innerText();
  check(/Chauffage des 12 derniers mois ≈\s\d+\skWh\/m², électricité \+ bois, sur \d+\sm²\s: (très bien|bien|moyennement|mal) isolé\./.test(isoM2), `isolation : kWh/m² électricité + bois absent (« ${isoM2} »)`);
  // #127: with the surfaces, the report situates the home in kWh/m²/an against the DPE thresholds
  await go(page, 'rapport');
  const dpe = (await page.locator('#report-dpe').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(
    /Repère en kWh\/m²\/an, pas un DPE/.test(dpe) && /Mesuré\s: [\d\u202f\u00a0]+\skWh\/m² d’énergie finale \(chauffage, électricité \+ bois, et eau chaude/.test(dpe) && /classe [A-G] à titre indicatif/.test(dpe) && /Comment c’est calculé/.test(dpe),
    `#127 : repère kWh/m²/an incomplet (« ${dpe.slice(0, 300)} »)`,
  );
  // #518: why it is not a DPE, the factors and the grid are folded, the grid is a list of 7 classes
  check(!(await page.locator('#report-dpe details').evaluate((d) => d.open)) && !/Pas un DPE\s:/.test(dpe), '#518 : l’explication « pas un DPE » n’est pas repliée');
  await page.locator('#report-dpe details summary').click();
  const grid = await page.locator('#dpe-grid li').allInnerTexts();
  check(grid.length === 7 && grid[0] === 'A\u00a0: 70 ou moins' && grid[6] === 'G\u00a0: plus de 420', `#518 : grille du DPE (« ${grid.join(' | ')} »)`);
  check(/Pas un DPE\s: /.test(await page.locator('#report-dpe details').innerText()), '#518 : « Pas un DPE » absent du repli');
  await go(page, 'piece-r-cuisine');
  const kitchen = await page.locator('#view').innerText();
  check(/Surface · kWh par m²[\s\S]{0,40}m² · chauffée au bois/.test(kitchen), `pièce Cuisine : surface sans « chauffée au bois » (${kitchen.slice(0, 200)})`);

  // #308: no card lost, each one at its new place; #309: every setting in ⚙ (one page each)
  progress('destinations des cartes');
  const tabTitles = new Map(); // D100: one title of the browser tab per view
  for (const [key, wants] of Object.entries(DESTINATIONS)) {
    await go(page, key);
    const tab = await page.title();
    check(/^.+ · Historique énergie$/.test(tab) && !tabTitles.has(tab), `D100 : #${key} : onglet « ${tab} »${tabTitles.has(tab) ? `, comme #${tabTitles.get(tab)}` : ''}`);
    tabTitles.set(tab, key);
    // #736 (D115): the Usages tab opens on « Mois », whose 8 days of the demo hold no shedding: its table over 12 months
    if (key === 'usages') {
      await page.click('[data-set=meter][data-value="12m"]');
      await ready(page);
    }
    for (const want of wants) {
      if (want.startsWith('text:')) {
        if (!(await page.locator('#view').innerText()).includes(want.slice(5))) errors.push(`${BROWSER} #${key} : « ${want.slice(5)} » absent`);
        continue;
      }
      await page.waitForSelector(want, { state: 'attached', timeout: 15000 }).catch(() => errors.push(`${BROWSER} #${key} : ${want} absent`));
    }
    await checkViolations(page, key);
  }
  // a room page from the list, and the Back button of the system comes back to the list
  await go(page, 'pieces');
  await page.locator('#view a[data-room-link]').first().click();
  await page.waitForSelector('#view[data-page^="piece-"] #room-detail canvas', { timeout: 15000 }).catch(() => errors.push(`${BROWSER} page Pièce : détail mois par mois absent`));
  check(await page.evaluate(() => document.activeElement?.id === 'page-title'), 'page Pièce : le titre ne reçoit pas le focus');
  check((await page.title()) === 'Une pièce · Historique énergie', `D100 : page Pièce : onglet « ${await page.title()} » (jamais le nom de la pièce)`);
  await page.goBack();
  await page.waitForSelector('#view[data-page=pieces]', { state: 'attached', timeout: 10000 }).catch(() => errors.push(`${BROWSER} retour du système : la liste des pièces ne revient pas`));
  await audit(page, 'pieces');

  // #840: « Volets fermés » and « Journée type » redraw their own card at each gesture, charts included
  progress('graphiques libérés');
  await go(page, 'historique-volets');
  const shutterChart = await page.waitForSelector('#shutters-chart canvas', { timeout: 20000 }).then(
    () => true,
    () => false,
  );
  check(shutterChart, '#840 : la démo ne dessine pas la comparaison des volets (le test de fuite n’éprouverait rien)');
  if (shutterChart) {
    const before = await leaked(page);
    for (let i = 0; i < 4; i++) {
      await page.locator('[data-shutters=tonight]').click();
      await page.waitForSelector('#shutters-chart canvas', { timeout: 20000 }).catch(() => errors.push(`${BROWSER} #840 : volets : comparaison absente après une note`));
    }
    await checkNoLeak(page, 'Volets fermés', 4, before);
  }
  await go(page, 'usages-journee');
  await page.waitForSelector('#curve-typical canvas', { timeout: 20000 }).catch(() => errors.push(`${BROWSER} #840 : Journée type absente`));
  const typicalLeak = await leaked(page);
  for (const g of ['weekend', 'weekday', 'weekend', 'weekday']) {
    await page.locator(`[data-curve-group="${g}"]`).click();
    await page.waitForSelector('#curve-typical canvas', { timeout: 20000 }).catch(() => errors.push(`${BROWSER} #840 : Journée type absente après « ${g} »`));
  }
  await checkNoLeak(page, 'Journée type', 4, typicalLeak);

  // S-6.6: research export
  progress('export recherche');
  // #1017: the CSV that follows the selection says it, and « Tout afficher » leaves it
  await go(page, 'historique');
  await page.click('#explore-card [data-set=cat][data-value=heating]');
  await go(page, 'outils-exports');
  check(/ne contient que cela/.test(await page.locator('#export-scope').innerText()), 'export : sélection en cours non annoncée');
  check(/\(sélection\)/.test(await page.locator('#export').innerText()), 'export : bouton sans « (sélection) »');
  await page.click('[data-filter-reset]');
  await ready(page);
  check((await page.locator('#export-scope').count()) === 0, 'export : sélection encore annoncée après « Tout afficher »');
  await page.click('[data-research]');
  await page.waitForSelector('#research-dialog[open] #research-go');
  await page.click('#research-go');
  check(/licence/.test(await page.locator('#research-status').innerText()), 'export recherche : licence non exigée');
  await page.selectOption('#research-license', 'CC-BY-4.0');
  await page.selectOption('#research-zone', 'H2b');
  await audit(page, 'export-recherche');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#research-go')]);
  const text = readFileSync(await dl.path(), 'utf8');
  check(dl.suggestedFilename() === 'energie-recherche-v1.csv', `export recherche : nom ${dl.suggestedFilename()}`);
  check(text.startsWith('# energie-recherche v1'), 'export recherche : en-tête absent');
  check(/^# Licence : CC-BY-4\.0/m.test(text), 'export recherche : licence absente');
  check(/^# Limite : Un seul logement/m.test(text), 'export recherche : limites absentes');
  check(/zone climatique H2b/.test(text), 'export recherche : zone absente');
  check(/^# Travaux : time \d+ Isolation/m.test(text), 'export recherche : travaux absents');
  check(!/\b20\d{2}-\d{2}-\d{2}/.test(text), 'export recherche : date réelle présente');
  check(!text.includes('Combles'), 'export recherche : précision libre des travaux exportée');
  check(/\nPièce A|,Pièce A,/.test(text) && /,1,/.test(text), 'export recherche : pseudonymes ou valeurs horaires absents');
  for (const s of [homeName, ...roomNames.filter((r) => !/^chauffe-eau$/i.test(r))]) {
    if (s.length >= 3 && text.includes(s)) errors.push(`${BROWSER}: export recherche : « ${s} » apparaît`);
  }
  check(/Fichier prêt/.test(await page.locator('#research-status').innerText()), 'export recherche : statut final absent');
  await page.screenshot({ path: `${OUT}/${BROWSER}-export-recherche.png` });
  await page.click('#research-close');
  check(!(await page.locator('#research-dialog[open]').count()), 'export recherche : la boîte ne se ferme pas');
  await checkViolations(page, 'export-recherche');
  await ctx.close();
  await browser.close();
} catch (err) {
  errors.push(`${BROWSER}: ${String(err)}`);
} finally {
  stop();
}
errors.push(...unservedRequests());
if (errors.length) console.error(errors.join('\n'));
console.log(errors.length ? `E2E ${BROWSER} : ÉCHEC` : `E2E ${BROWSER} : OK (captures dans ${OUT})`);
process.exit(errors.length ? 1 : 0);
