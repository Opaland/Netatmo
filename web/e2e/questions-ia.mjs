// #727: the answers of the month to fixed questions, written by the AI, under the analysis (Outils →
// Analyse IA), on the fixture « questions-repondues » (collector/fixtures.py: the answers of the last
// month written by the collector's own path, facts of collector/questions.py, each answer made of its
// numbers):
// - the card lists the questions answered, and no answer before a touch;
// - a touch shows the question and its answer in two bubbles; the answer's bubble, its tag « rédigée par
//   l'IA », its text and « Les chiffres font foi » are PAINTED, inside the card, at 1280 px and at 360 px
//   with text at 200 % in DejaVu Sans (the worst case, A6); the touched question is pressed and keeps
//   the focus; another touch shows another answer; axe clean, no scroll in width;
// - the rooms under their names, never a pseudonym; questions-ia.enc.json asked once;
// - the demo (no flag `has_ia_questions`): nothing of it, and questions-ia.enc.json never asked.
// Run after `npm run build`: node e2e/questions-ia.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'questions-repondues';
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
const asked = [];
page.on('request', (r) => r.url().includes('questions-ia.enc.json') && asked.push(r.url()));
const CARD = '#ia-questions-card';
// what is painted, not what is in the DOM (A28): the part scrolled into view, the element at the centre of
// its first line box inside the window is the part itself (or inside it), and that box inside the card
const painted = async (css) => {
  const el = page.locator(css).first();
  if (!(await el.count())) return false;
  await el.scrollIntoViewIfNeeded();
  return el.evaluate((node, card) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight);
    if (!box) return false;
    const frame = document.querySelector(card)?.getBoundingClientRect();
    if (!frame || box.left < frame.left - 0.5 || box.right > frame.right + 0.5) return false;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !!hit && (hit === node || node.contains(hit));
  }, CARD);
};
const touch = async (id) => {
  await page.locator(`[data-ia-question="${id}"]`).click();
  await ready(page);
};

try {
  // 1. the demo has no answers: nothing of them, the document never asked
  await openDemo(page, base);
  await goto(page, 'outils-analyse');
  check((await page.locator(`${CARD}, .chat-bubble`).count()) === 0, 'démo : des questions montrées sans le drapeau has_ia_questions');
  check(asked.length === 0, `démo : questions-ia.enc.json demandé sans le drapeau (${asked.length})`);

  // 2. the fixture: the questions listed, no answer before a touch
  await openDemo(page, base, FIXTURE);
  await goto(page, 'outils-analyse');
  const ids = await page.locator(`${CARD} [data-ia-question]`).evaluateAll((bs) => bs.map((b) => b.dataset.iaQuestion));
  check(ids.length >= 5, `${FIXTURE} : ${ids.length} question(s) listée(s), attendu au moins 5`);
  check(ids.includes('piece') && ids.includes('cout'), `${FIXTURE} : questions listées ${ids.join(', ')}`);
  check(await painted(`${CARD} [data-ia-question="cout"]`), `${FIXTURE} : la première question n’est pas peinte`);
  check((await page.locator(`${CARD} .chat-answer`).count()) === 0, `${FIXTURE} : une réponse montrée avant tout toucher`);

  // 3. a touch: the question and its answer in two bubbles, painted, pressed, the focus kept
  await touch('piece');
  check((await page.locator('[data-ia-question="piece"]').getAttribute('aria-pressed')) === 'true', `${FIXTURE} : la question touchée n’est pas marquée`);
  check(await page.evaluate(() => document.activeElement?.getAttribute('data-ia-question') === 'piece'), `${FIXTURE} : le focus quitte la question touchée`);
  const question = await page.locator('#ia-chat-question').innerText();
  check(/Quelle pièce a le plus dérivé/.test(question), `${FIXTURE} : la bulle de la question dit « ${question} »`);
  const answer = await page.locator('#ia-chat-answer').innerText();
  check(!/Pièce [A-Z]\b|prise \d/.test(answer), `${FIXTURE} : un pseudonyme reste dans la réponse, au lieu du nom`);
  check(/kWh/.test(answer), `${FIXTURE} : la réponse ne dit pas ses kWh`);
  for (const [css, what] of [
    ['#ia-chat-question', 'la bulle de la question'],
    ['#ia-chat-answer .tag', 'l’étiquette « rédigée par l’IA »'],
    ['#ia-chat-answer .md p', 'le texte de la réponse'],
    ['#ia-chat-answer .chat-trust', '« Les chiffres font foi »'],
  ])
    check(await painted(css), `${FIXTURE} : ${what} n’est pas peint à 1 280 px`);
  // the question on the right, the answer on the left (a conversation)
  const sides = await page.evaluate(() => {
    const q = document.getElementById('ia-chat-question')?.getBoundingClientRect();
    const a = document.getElementById('ia-chat-answer')?.getBoundingClientRect();
    return q && a ? { q: q.right, a: a.left, qLeft: q.left } : null;
  });
  check(!!sides && sides.q > sides.a && sides.qLeft > sides.a, `${FIXTURE} : la question n’est pas à droite de la réponse (${JSON.stringify(sides)})`);
  await touch('cout');
  check(/l.an dernier|un an avant/.test(await page.locator('#ia-chat-answer').innerText()), `${FIXTURE} : la réponse au coût ne s’affiche pas`);
  check((await page.locator(`${CARD} [aria-pressed="true"]`).count()) === 1, `${FIXTURE} : plus d’une question marquée`);

  // 4. at 360 px with text at 200 % in DejaVu Sans: each part painted inside the card, axe, no scroll in width
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await ready(page);
  for (const [css, what] of [
    [`${CARD} h2`, 'le titre'],
    [`${CARD} [data-ia-question="cout"]`, 'la question touchée'],
    ['#ia-chat-question', 'la bulle de la question'],
    ['#ia-chat-answer .tag', 'l’étiquette « rédigée par l’IA »'],
    ['#ia-chat-answer .md p', 'le texte de la réponse'],
    ['#ia-chat-answer .chat-trust', '« Les chiffres font foi »'],
    [`${CARD} .insight-usage`, 'le coût'],
  ])
    check(await painted(css), `${FIXTURE} : ${what} n’est pas peint dans la carte à 360 px, texte 200 %`);
  for (const v of await seriousAxe(page)) errors.push(`${FIXTURE} : axe ${v.id} → ${v.targets.join(' | ')}`);
  const out = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(out <= 0, `${FIXTURE} à 360 px, texte 200 % : la page défile en largeur de ${out} px`);
  check(asked.length === 1, `${FIXTURE} : questions-ia.enc.json demandé ${asked.length} fois (attendu 1)`);
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Questions du mois : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Questions du mois : OK');
