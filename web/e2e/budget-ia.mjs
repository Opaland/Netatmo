// #729: the budget guards of the calls to Claude, as État des données shows them, on the fixture
// « ia-bloquee » (collector/fixtures.py: a made-up burst of key checks trips the breaker through the
// harness's own ledger, after a made-up analysis of 0,42 $). Checked:
// - the plain demo (no ledger) says nothing of it;
// - the fixture: the spending of the month against its cap, the calls of the day, « disjoncteur
//   coupé », and the line of the alert with how to rearm (IA_REARMER) are PAINTED (elementFromPoint
//   once scrolled into view), not only in the DOM;
// - axe clean, nothing sticks out at 360 px with text at 200 % (DejaVu Sans, the CI's font).
// Run after `npm run build`: node e2e/budget-ia.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'ia-bloquee';
if (!existsSync(join(WEB, 'dist/demo-fixtures', FIXTURE, 'meta.enc.json'))) {
  execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), FIXTURE], { cwd: join(WEB, '..'), stdio: 'inherit' });
}
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4198));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));

/** The sources of État des données are folded: opened as a person would (a click on the summary). */
async function openSources() {
  await goto(page, 'etat');
  const fold = page.locator('#sources-fold');
  if (!(await fold.evaluate((d) => d.open))) await fold.locator('summary').click();
  await ready(page);
}

/** Is the element's text painted where it is (its centre, once scrolled into view, hits it)? */
const painted = (css) =>
  page.evaluate((css) => {
    const el = document.querySelector(css);
    if (!el) return 'absent';
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return 'vide';
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    return hit && (hit === el || el.contains(hit)) ? 'peint' : `recouvert par ${hit?.tagName ?? 'rien'}`;
  }, css);

try {
  // 1. The plain demo: no ledger, nothing said
  await openDemo(page, base);
  await openSources();
  check((await page.locator('#ia-budget').count()) === 0, 'démo : une ligne de budget IA sans grand livre');

  // 2. The fixture: spending, calls of the day, breaker, how to rearm
  await openDemo(page, base, FIXTURE);
  await openSources();
  const seen = async () => [await painted('#ia-budget'), await painted('.ia-blocked')];
  let state = ['?'];
  for (let i = 0; i < 20 && state.some((s) => s !== 'peint'); i++) {
    if (i) await frames(page);
    state = await seen();
  }
  check(state.every((s) => s === 'peint'), `État des données : budget IA non peint (${state.join(', ')})`);
  const line = await page.locator('#ia-budget').innerText();
  check(/dépense estimée du mois 0,42 \$ sur 2,00 \$/.test(line), `budget IA : dépense du mois attendue « 0,42 $ sur 2,00 $ », lu « ${line} »`);
  check(/10 appels aujourd’hui sur 20/.test(line), `budget IA : appels du jour attendus « 10 … sur 20 » (l’analyse et 9 vérifications ; la 11e coupe), lu « ${line} »`);
  check(/disjoncteur coupé/.test(line), `budget IA : « disjoncteur coupé » absent (${line})`);
  const alert = await page.locator('.ia-blocked').first().innerText();
  check(/IA coupée par le disjoncteur depuis le .*plus de 10 appels en une heure.*IA_REARMER/s.test(alert), `budget IA : marche à suivre absente (${alert})`);
  check(!/\d+[.,]\d+|\$/.test(alert), `budget IA : un montant dans la ligne d’alerte (${alert})`);
  for (const v of await seriousAxe(page)) errors.push(`État des données : axe ${v.id} → ${v.targets.join(' | ')}`);

  // 3. 360 px, text at 200 %, DejaVu Sans (A6): nothing of the card sticks out of the window
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await openSources();
  let out = ['?'];
  for (let i = 0; i < 20 && out.length; i++) {
    if (i) await frames(page);
    out = await page.evaluate(() =>
      [...document.querySelectorAll('#sources-fold *')]
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    );
  }
  check(!out.length, `État des sources à 360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
  state = ['?'];
  for (let i = 0; i < 20 && state.some((s) => s !== 'peint'); i++) {
    if (i) await frames(page);
    state = await seen();
  }
  check(state.every((s) => s === 'peint'), `360 px, 200 % : budget IA non peint (${state.join(', ')})`);
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Budget IA : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Budget IA : OK');
