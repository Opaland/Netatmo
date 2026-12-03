// #724: the drift of the home's standby, on the Compteur's « Veille » page (#compteur-veille, the
// address the issue « 📈 Consommation de veille en hausse » links to), on the fixture
// « veille-en-hausse » (collector/fixtures.py: +80 W on the last 7 nights of the demo's curve, checked
// by the collector's own nightly rule). Checked:
// - the plain demo (no drift) says nothing of it;
// - the fixture: « Veille en hausse », the nights, the watts above the reference and the euros per year
//   are PAINTED (elementFromPoint once scrolled into view), not only in the DOM;
// - axe clean, nothing sticks out at 360 px with text at 200 % (DejaVu Sans, the CI's font).
// Run after `npm run build`: node e2e/veille-en-hausse.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'veille-en-hausse';
if (!existsSync(join(WEB, 'dist/demo-fixtures', FIXTURE, 'meta.enc.json'))) {
  execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), FIXTURE], { cwd: join(WEB, '..'), stdio: 'inherit' });
}
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4199));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));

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

/** Every part of the note painted: its title (its paragraph: at 200 % the bold title wraps, and its box holds the gap), then its two paragraphs. */
const PARTS = ['#standby-drift p:nth-of-type(1)', '#standby-drift p:nth-of-type(2)', '#standby-drift p:nth-of-type(3)'];
async function seen() {
  let state = ['?'];
  for (let i = 0; i < 20 && state.some((s) => s !== 'peint'); i++) {
    if (i) await frames(page);
    state = [];
    for (const css of PARTS) state.push(await painted(css));
  }
  return state;
}

try {
  // 1. The plain demo: no drift, nothing said (checked once the page and its cards are there)
  await openDemo(page, base);
  await goto(page, 'compteur-veille');
  await ready(page);
  check((await page.locator('#standby-card').count()) === 1, 'démo : la carte Veille est absente');
  check((await page.locator('#standby-drift').count()) === 0, 'démo : « Veille en hausse » sans dérive');

  // 2. The fixture: the nights, the watts and the euros, painted
  await openDemo(page, base, FIXTURE);
  await goto(page, 'compteur-veille');
  await ready(page);
  const state = await seen();
  check(state.every((s) => s === 'peint'), `Veille en hausse non peinte (${state.join(', ')})`);
  const text = (await page.locator('#standby-drift').innerText()).replace(/\s+/g, ' ');
  check(/Veille en hausse/.test(text), `titre absent (${text})`);
  check(/Du \d{1,2}(er)? \S+( \d{4})? au \d{1,2}(er)? \S+( \d{4})?, 5 nuits de suite/.test(text), `nuits absentes (${text})`);
  const plus = /\+(\d+) W au-dessus des (\d+) nuits d'avant/.exec(text);
  check(plus && Number(plus[1]) >= 40 && Number(plus[2]) >= 20, `watts au-dessus de la référence absents ou sous le seuil (${text})`);
  check(/€ de plus par an au prix actuel/.test(text), `euros par an absents (${text})`);
  for (const v of await seriousAxe(page)) errors.push(`Veille : axe ${v.id} → ${v.targets.join(' | ')}`);

  // 3. 360 px, text at 200 %, DejaVu Sans (A6): nothing of the page sticks out of the window
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await ready(page);
  let out = ['?'];
  for (let i = 0; i < 20 && out.length; i++) {
    if (i) await frames(page);
    out = await page.evaluate(() =>
      [...document.querySelectorAll('#standby-card *')]
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    );
  }
  check(!out.length, `Veille à 360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(wide <= 0, `Veille à 360 px, texte 200 % : la page défile de ${wide} px en largeur`);
  const small = await seen();
  check(small.every((s) => s === 'peint'), `360 px, 200 % : Veille en hausse non peinte (${small.join(', ')})`);
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Veille en hausse : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Veille en hausse : OK');
