// #792: the proposed changes of the heating schedule (Outils → « Mes plannings »), on the fixture
// « reglages-proposes » (collector/fixtures.py: two rooms drawn over the last month, the changes found by
// the collector's own rule, the texts made of their numbers):
// - three lines at most, each with its room under its real name, the change in °C, the moment and the
//   gain, PAINTED inside the card at 1280 px and at 360 px with text at 200 % in DejaVu Sans (A6, A28);
//   the tag « rédigés par l'IA », « Rien n'est changé à votre place »; axe clean, no scroll in width;
// - no pseudonym in the texts; reglages-ia.enc.json asked once;
// - the demo (no flag `has_ia_reglages`): nothing of it, the document never asked.
// Run after `npm run build`: node e2e/reglages-ia.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'reglages-proposes';
if (!existsSync(join(WEB, 'dist/demo-fixtures', FIXTURE, 'meta.enc.json'))) {
  execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), FIXTURE], { cwd: join(WEB, '..'), stdio: 'inherit' });
}

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4199));
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
const asked = [];
page.on('request', (r) => r.url().includes('reglages-ia.enc.json') && asked.push(r.url()));
const CARD = '#ia-reglages';
// what is painted, not what is in the DOM (A28)
const painted = async (css) => {
  const el = page.locator(css).first();
  if (!(await el.count())) return false;
  await el.scrollIntoViewIfNeeded();
  return el.evaluate((node, card) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight);
    const frame = document.querySelector(card)?.getBoundingClientRect();
    if (!box || !frame || box.left < frame.left - 0.5 || box.right > frame.right + 0.5) return false;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !!hit && (hit === node || node.contains(hit));
  }, CARD);
};
const PARTS = [
  [`${CARD} h2`, 'le titre'],
  [`${CARD} .tag`, 'l’étiquette « rédigés par l’IA »'],
  [`${CARD} li b`, 'la pièce et sa consigne'],
  [`${CARD} li p:nth-of-type(2)`, 'le moment et le gain'],
  [`${CARD} li .md p`, 'le texte'],
  [`${CARD} .insight-usage`, 'le coût'],
];

try {
  // 1. the demo has none: nothing of them, the document never asked
  await openDemo(page, base);
  await goto(page, 'outils-plannings');
  await page.waitForSelector('#plannings-summary');
  check((await page.locator(CARD).count()) === 0, 'démo : des réglages proposés sans le drapeau has_ia_reglages');
  check(asked.length === 0, 'démo : reglages-ia.enc.json demandé sans le drapeau');

  // 2. the fixture: three lines, with their figures
  await openDemo(page, base, FIXTURE);
  await goto(page, 'outils-plannings');
  await page.waitForSelector(CARD);
  await ready(page);
  const said = (await page.locator(CARD).innerText()).replace(/\s+/g, ' ');
  check((await page.locator(`${CARD} li:has(.md)`).count()) === 3, `${FIXTURE} : trois propositions attendues → ${said.slice(0, 300)}`);
  check(/Salon : 20,0 → 19,0 °C/.test(said) && /la nuit, de 22 h à 7 h · ≈ \d+ €, \d+ kWh sur le mois/.test(said), `${FIXTURE} : la nuit du salon n’est pas chiffrée → ${said.slice(0, 300)}`);
  check(/Si la pièce est vide en semaine/.test(said), `${FIXTURE} : la condition de la journée n’est pas dite`);
  check(/Rien n’est changé à votre place/.test(said), `${FIXTURE} : la lecture seule n’est pas dite`);
  check(!/Pièce [A-Z]\b/.test(said), `${FIXTURE} : un pseudonyme reste à l’écran`);
  for (const [css, what] of PARTS) check(await painted(css), `${FIXTURE} : ${what} n’est pas peint à 1 280 px`);

  // 3. 360 px, text at 200 % in DejaVu Sans
  await page.setViewportSize({ width: 360, height: 780 });
  const big = await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await ready(page);
  for (const [css, what] of PARTS) check(await painted(css), `${FIXTURE} : ${what} n’est pas peint dans la carte à 360 px, texte 200 %`);
  for (const v of await seriousAxe(page)) errors.push(`${FIXTURE} : axe ${v.id} → ${v.targets.join(' | ')}`);
  const out = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(out <= 0, `${FIXTURE} à 360 px, texte 200 % : la page défile en largeur de ${out} px`);
  check(asked.length === 1, `${FIXTURE} : reglages-ia.enc.json demandé ${asked.length} fois (attendu 1)`);
  await big.evaluate((n) => n.remove());
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Réglages proposés : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Réglages proposés : OK');
