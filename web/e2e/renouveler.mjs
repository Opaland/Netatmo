// #750: a token to renew, from the alert to the field to fill. The fixture « compte-charge »
// (collector/fixtures.py: the AI key refused, the Linky consent expiring in 12 days) is opened as
// real data (lock screen, passphrase « demo »), so that ⚙ Sources de données has its fields.
// - the header pill is orange and says « à renouveler » (painted: its dot, its words);
// - an alert on the Accueil names both sources and links to ⚙ Sources de données;
// - from the Accueil alert to the field « Jeton Conso API » shown and focused: 2 gestures; from
//   the pill: 3 (pill → État des données → Sources de données → « Aller au champ »), never more;
// - the pill and État des données say the same words, also on the demo and on fixtures whose
//   month is incomplete or estimated (one rule, freshness.ts `monthStatus`).
// Run after `npm run build` and the fixtures: node e2e/renouveler.mjs (port E2E_PORT;
// E2E_BROWSER=webkit|chromium; the fixtures are made if absent).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { SHOT, capturesOut } from './captures.mjs';
import { frames, goto, openData, openDemo, ready, seedStorage, serveFixtureAsData, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(WEB, 'dist/demo-fixtures');
const RICH = 'compte-charge';
/** Fixtures in demo mode whose current month may be incomplete or estimated (pill vs État). */
const SAME_WORDS = [null, 'piece-hors-ligne', 'trous-reels'];
for (const f of [RICH, ...SAME_WORDS.filter(Boolean)]) {
  if (!existsSync(join(FIXTURES, f, 'meta.enc.json'))) execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', FIXTURES, f], { cwd: join(WEB, '..'), stdio: 'inherit' });
}
const BROWSER = process.env.E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const MAX_GESTURES = 3; // #750: « de l'alerte au champ à remplir : 3 gestes au plus »
const errors = [];
const check = (ok, msg) => ok || errors.push(`${BROWSER}: ${msg}`);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4206));
const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();

/** The pill's state: its class, the words painted (long or short form) and those read aloud. */
const pill = (page) =>
  page.evaluate(() => {
    const p = document.querySelector('.top .tag-state');
    const shown = [...p.querySelectorAll('.tag-long, .tag-short')].find((s) => getComputedStyle(s).display !== 'none');
    const r = p.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const dot = getComputedStyle(p.querySelector('.dot')).backgroundColor;
    const warn = getComputedStyle(document.documentElement).getPropertyValue('--state-warn').trim();
    const probe = document.createElement('i');
    probe.style.color = warn;
    document.body.append(probe);
    const warnRgb = getComputedStyle(probe).color;
    probe.remove();
    return { cls: p.className, shown: shown?.textContent ?? '', said: p.querySelector('.sr-only')?.textContent ?? '', painted: !!hit && p.contains(hit), orange: dot === warnRgb };
  });

/** The field `name` is in the viewport, painted at its centre, and the focus is on it or its fieldset. */
const fieldReached = (page, name) =>
  page.evaluate((name) => {
    const input = document.querySelector(`#secrets-form input[name="${name}"]`);
    if (!input) return 'absent';
    const r = input.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight || r.width === 0) return `hors de l'écran (haut ${Math.round(r.top)} px, écran ${innerHeight} px)`;
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (hit !== input && !input.closest('label')?.contains(hit)) return `recouvert par ${hit?.tagName}.${hit?.className}`;
    const a = document.activeElement;
    if (a !== input && !(a?.tagName === 'FIELDSET' && a.contains(input))) return `focus sur ${a?.tagName}#${a?.id}`;
    return 'ok';
  }, name);

/** Click `css` (one gesture) and wait for the page it shows. */
async function gesture(page, css, count) {
  await page.locator(css).first().click();
  await frames(page);
  await ready(page);
  return count + 1;
}

/** Every gesture until the field is reached, from `start` (a hash) along `path` (selectors). */
async function walk(page, start, path, label) {
  await goto(page, start);
  let n = 0;
  for (const css of path) {
    if (!(await page.locator(css).count())) return check(false, `${label} : geste ${n + 1}, rien à toucher (${css})`) && n;
    n = await gesture(page, css, n);
  }
  let state = '';
  for (let i = 0; i < 40 && state !== 'ok'; i++) {
    state = await fieldReached(page, 'ENEDIS_TOKEN');
    if (state !== 'ok') await frames(page);
  }
  check(state === 'ok', `${label} : le champ « Jeton Conso API » n'est pas atteint (${state})`);
  check(n <= MAX_GESTURES, `${label} : ${n} gestes, ${MAX_GESTURES} au plus`);
  return n;
}

/** The words of État des données (its first alert) and of the pill agree. */
async function sameWords(page, label) {
  await goto(page, 'etat');
  await page.waitForSelector('#etat-bilan:not([aria-busy])', { timeout: 60000 });
  const p = await pill(page);
  const etat = await page.evaluate(() => ({
    head: document.querySelector('#view .alert b')?.textContent ?? '',
    tile: document.querySelector('#etat-bilan .kpis .kpi-sub')?.textContent?.trim() ?? '',
  }));
  const words = p.said.replace(/^\s: /, '').replace(/, voir l'état des données$/, '');
  check(etat.head.includes(words) || (words === 'à jour' && /^Données à jour/.test(etat.head)), `${label} : la pastille dit « ${words} », État des données « ${etat.head} »`);
  const inc = /(\d+) jours? incomplets?/.exec(etat.tile);
  const est = /dont (\d+) estimés?/.exec(etat.tile);
  if (p.cls.includes('bad')) return { words, tile: etat.tile };
  if (inc) check(new RegExp(`\\b${inc[1]} jours? incomplets?`).test(words) || /renouveler|échec/.test(words), `${label} : État compte « ${etat.tile} », la pastille dit « ${words} »`);
  else if (est) check(new RegExp(`\\b${est[1]} jours? estimés?`).test(words) || /renouveler|échec/.test(words), `${label} : État compte « ${etat.tile} », la pastille dit « ${words} »`);
  else if (/tous complets/.test(etat.tile)) check(!/incomplet|estimé/.test(words), `${label} : État dit « tous complets », la pastille « ${words} »`);
  return { words, tile: etat.tile };
}

try {
  // ------------------------------------------------------------ the fuller account, as real data
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: BROWSER === 'chromium', serviceWorkers: 'block' });
  await seedStorage(ctx, { state: '{}' }); // a device already used: no first launch
  await serveFixtureAsData(ctx, base, join(FIXTURES, RICH));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${BROWSER}: erreur JS ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${BROWSER}: console ${m.text()}`));
  await openData(page, base, 'demo', 'accueil');

  const p = await pill(page);
  check(/\bwarn\b/.test(p.cls) && p.orange, `pastille : pas orange (${p.cls})`);
  check(p.painted, 'pastille : recouverte');
  check(/2 jetons à renouveler/.test(p.said), `pastille : lue « ${p.said} », attendu « 2 jetons à renouveler »`);
  check(/à renouveler|!/.test(p.shown), `pastille : affiche « ${p.shown} »`);
  // the long form, where the header has room for it (#348: the short one at 360 px)
  await page.setViewportSize({ width: 1024, height: 740 });
  await frames(page);
  const wide = await pill(page);
  check(/· à renouveler$/.test(wide.shown.trim()), `pastille à 1024 px : « ${wide.shown} », attendu « Données du … · à renouveler »`);
  await page.setViewportSize({ width: 360, height: 740 });
  await frames(page);

  // the Accueil alert: both sources, its link painted
  const card = await page.evaluate(() => {
    // D140: the tokens to renew are a row of « À faire »
    const a = document.querySelector('#todo a.row[href="#parametres-sources"]');
    if (!a) return null;
    const el = a;
    a.scrollIntoView({ block: 'center' });
    const r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { text: el.textContent, link: !!hit && a.contains(hit), h: r.height };
  });
  check(!!card, 'Accueil : pas d’alerte « jeton à renouveler »');
  if (card) {
    // #910: with several sources the row names them; the reason of each is said where it is renewed
    check(/Analyse IA et Linky\./.test(card.text) && !/refusé|expire/.test(card.text), `Accueil : la ligne ne nomme pas les deux sources, ou garde leur détail (${card.text})`);
    check(card.link, 'Accueil : le lien « Renouveler » est recouvert');
    check(card.h >= 24, `Accueil : lien de ${card.h} px de haut (WCAG 2.5.8 : 24 px)`);
  }

  // from the alert to the field to fill
  const fromHome = await walk(page, 'accueil', ['#todo a.row[href="#parametres-sources"]', '[data-renew-field="ENEDIS_TOKEN"]'], 'depuis l’Accueil');
  const fromPill = await walk(page, 'accueil', ['.top .tag-state', '#renew-etat a[href="#parametres-sources"]', '[data-renew-field="ENEDIS_TOKEN"]'], 'depuis la pastille');
  const sources = await page.locator('#renew-sources').innerText();
  check(/Connectez-vous d’abord à GitHub/.test(sources), `Sources : l’alerte ne dit pas de se connecter d’abord (${sources})`);
  check(/Aller au champ «\sClé API Anthropic\s»/.test(sources), 'Sources : pas de chemin vers la clé Anthropic (#716)');
  await page.screenshot({ path: `${OUT}/${SHOT}renouveler-champ.png` });
  await sameWords(page, RICH);
  await ctx.close();

  // ------------------------------------------------------------ the same words, pill and État
  const said = [];
  for (const f of SAME_WORDS) {
    const c = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
    const pg = await c.newPage();
    pg.on('pageerror', (e) => errors.push(`${BROWSER}: erreur JS ${e.message}`));
    await openDemo(pg, base, f);
    said.push(`${f ?? 'démo'} : ${JSON.stringify(await sameWords(pg, f ?? 'démo'))}`);
    await c.close();
  }
  console.log(`${BROWSER} : de l’alerte au champ, ${fromHome} gestes depuis l’Accueil, ${fromPill} depuis la pastille\n${said.join('\n')}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`${BROWSER} : jeton à renouveler, OK`);
