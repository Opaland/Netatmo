// #722: the reviews of the heating season and of the year written by the AI, in the Rapport annuel, on
// the fixture « bilan-redige » (collector/fixtures.py: the reviews of the latest finished season and
// year, written by the collector's own path, facts of collector/review.py, a text made of their numbers):
// - the report of the season's last year shows « Bilan de l’hiver …, d’octobre à avril », the report of the
//   year before the year's own review; each card, its tag « rédigée par l'IA », the text, the computed
//   figures, the three ways to save in their rank and their hypothesis, « Les chiffres font foi » are
//   PAINTED at 360 px with text at 200 % in DejaVu Sans (the worst case, A6); axe clean, no scroll in width;
// - « à climat égal » of the card is the report's own (one rule: perDjuChange, AGENTS.md §5);
// - the rooms under their names, never a pseudonym; bilan.enc.json asked once;
// - the demo (no flag `has_bilan`): nothing of it, and bilan.enc.json never asked.
// Run after `npm run build`: node e2e/bilan.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'bilan-redige';
if (!existsSync(join(WEB, 'dist/demo-fixtures', FIXTURE, 'meta.enc.json'))) {
  execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), FIXTURE], { cwd: join(WEB, '..'), stdio: 'inherit' });
}
// The periods the fixture writes (collector/review.py latest_periods), from the day it is read at
// (today.txt): the season that ended on April 30th, and the year before.
const today = new Date(readFileSync(join(WEB, 'dist/demo-fixtures', FIXTURE, 'today.txt'), 'utf8').trim());
const seasonEnd = today.getUTCMonth() + 1 > 4 ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
const SEASON = `saison-${seasonEnd - 1}-${seasonEnd}`;
const YEAR = today.getUTCFullYear() - 1;

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4199));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
const asked = [];
page.on('request', (r) => r.url().includes('bilan.enc.json') && asked.push(r.url()));
const text = (css) => page.locator(css).first().innerText();
const year = async (y) => {
  await page.locator('select[data-set="reportYear"]').selectOption(String(y));
  await ready(page);
};
// what is painted, not what is in the DOM (A28): the part scrolled into view, the element at the centre of
// its first line box inside the window is the part itself (or inside it)
const painted = async (css) => {
  const el = page.locator(css).first();
  if (!(await el.count())) return false;
  await el.scrollIntoViewIfNeeded();
  return el.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight);
    if (!box) return false;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !!hit && (hit === node || node.contains(hit));
  });
};
/** The signed integer of « +6 % » / « −15 % » / « 0 % » in `s`, after `after`. */
const signedAfter = (s, after) => {
  const m = new RegExp(`${after}[^+−\\-\\d]*([+−-]?)\\s*(\\d+)\\s*%`).exec(s);
  return m ? (m[1] === '−' || m[1] === '-' ? -1 : 1) * Number(m[2]) : null;
};

try {
  // 1. the demo has no review: nothing of it, the document never asked
  await openDemo(page, base);
  await goto(page, 'rapport');
  check((await page.locator('#report-review-zone, .review-note').count()) === 0, 'démo : un bilan montré sans le drapeau has_bilan');
  check(asked.length === 0, `démo : bilan.enc.json demandé sans le drapeau (${asked.length})`);

  // 2. the fixture: the season in the report of its last year, the year in its own; « à climat égal » agrees
  await openDemo(page, base, FIXTURE);
  await goto(page, 'rapport');
  await year(seasonEnd);
  check((await page.locator(`#review-${SEASON}`).count()) === 1, `${FIXTURE} : bilan de la saison absent du rapport ${seasonEnd}`);
  await year(YEAR);
  const card = `#review-annee-${YEAR}`;
  check((await page.locator(card).count()) === 1, `${FIXTURE} : bilan de l’année ${YEAR} absent de son rapport`);
  const facts = await text('.report ul.facts');
  // #1006: « électrique » when the stove burnt wood, the electricity's change first
  const reportClimate = signedAfter(facts.replace('le chauffage électrique', 'le chauffage'), 'À climat égal, le chauffage a évolué de');
  const cardClimate = signedAfter(await text(`${card} .review-figures`), 'À climat égal\u00a0:');
  check(reportClimate !== null && reportClimate === cardClimate, `${FIXTURE} : à climat égal, rapport ${reportClimate} %, bilan ${cardClimate} % (une seule règle)`);
  // #1027: the days without a reading of the year before are out of both years, and it is said
  check(/\d+ jours relevés les deux années/.test(await text('#report-days-read')), `${FIXTURE} : jours comparés non dits sous le tableau`);
  const tracks = await page.locator(`${card} .review-tracks li`).allInnerTexts();
  check(tracks.length === 3, `${FIXTURE} : ${tracks.length} piste(s), attendu 3`);
  const euros = tracks.map((t) => Number((/environ (\d+)\s€/.exec(t) ?? [])[1]));
  check(euros.every((e, i) => Number.isFinite(e) && (i === 0 || euros[i - 1] >= e)), `${FIXTURE} : pistes non classées par euros (${tracks.join(' | ')})`);
  check(!/Pièce [A-Z]\b|prise \d/.test(await text(card)), `${FIXTURE} : un pseudonyme reste dans la carte, au lieu du nom`);
  check(/7\s% de chauffage en moins par degré/.test(await text(`${card} .review-hypothesis`)), `${FIXTURE} : l’hypothèse des pistes n’est pas dite`);

  // 3. at 360 px with text at 200 % in DejaVu Sans: each part painted, axe, no scroll in width
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await ready(page);
  for (const [css, what] of [
    [`${card} h3`, 'le titre'],
    [`${card} .tag`, 'l’étiquette « rédigée par l’IA »'],
    [`${card} .md`, 'le texte'],
    [`${card} .review-figures li`, 'la première ligne des chiffres'],
    [`${card} .review-tracks li`, 'la première piste'],
    [`${card} .review-tracks li:last-child`, 'la troisième piste'],
    [`${card} .review-hypothesis`, 'l’hypothèse'],
    [`${card} .day-note-trust`, '« Les chiffres font foi »'],
  ])
    check(await painted(css), `${FIXTURE} : ${what} du bilan n’est pas peint à 360 px, texte 200 %`);
  const note = await text(card);
  check(/rédigée par l.IA/.test(note) && /Les chiffres font foi/.test(note), `${FIXTURE} : étiquette ou « Les chiffres font foi » absents`);
  for (const v of await seriousAxe(page)) errors.push(`${FIXTURE} : axe ${v.id} → ${v.targets.join(' | ')}`);
  const out = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(out <= 0, `${FIXTURE} à 360 px, texte 200 % : la page défile en largeur de ${out} px`);
  check(asked.length === 1, `${FIXTURE} : bilan.enc.json demandé ${asked.length} fois (attendu 1)`);
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Bilan : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Bilan : OK');
