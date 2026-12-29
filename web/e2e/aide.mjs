// #748: ⚙ « Aide et lexique » and the lexicon of the whole app, in Chromium:
// - two gestures from the Accueil (⚙, then the line of the list), in the full view and in the
//   simple one, and from the Aide tab of the simple view; every term of the lexicon there, with its
//   definition, and the link to docs/INSTALLER.md on GitHub; axe; 360 px at 200 % without scroll;
// - a term touched on the Accueil shows its definition (painted, not only in the DOM) and closes
//   again; « 1 234 kWh » made touchable stays on one line with its number (#389);
// - no term of the lexicon without its touchable definition in its card on the pages seen here (the
//   sweep checks every page: e2e/lexique.mjs).
// - #1198: ⚙ « Fiche de reprise », printed to PDF: two A4 pages, a blank line for the passphrase.
// Run after `npm run build`: node e2e/aide.mjs   (port E2E_PORT, default 4198)
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seedStorage, seriousAxe, startPreview } from './lib.mjs';
import { lexiconMatches, untermed } from './lexique.mjs';

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const TERMS = lexiconMatches().map(([t]) => t);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4198));
const browser = await chromium.launch();

/** Click `css` and wait for the page `key`, drawn and settled. */
async function gesture(page, css, key) {
  await page.locator(css).first().click();
  await page.waitForSelector(`#view[data-page="${key}"]`, { state: 'attached', timeout: 30000 });
  await ready(page);
}

/** The help page: its title, every term with its definition, the guide, axe, nothing untermed. */
async function helpPage(page, where) {
  check((await page.locator('#page-title').innerText()).trim() === 'Aide et lexique', `${where} : titre « ${await page.locator('#page-title').innerText()} »`);
  const terms = await page.$$eval('#view dl.lexicon dfn[data-term]', (d) => d.map((x) => [x.dataset.term, x.closest('div').querySelector('dd')?.textContent.trim() ?? '']));
  check(terms.length === TERMS.length, `${where} : ${terms.length} termes dans le lexique, ${TERMS.length} attendus`);
  for (const t of TERMS) check(terms.some(([k, def]) => k === t && def.length > 20), `${where} : « ${t} » absent du lexique ou sans définition`);
  for (const w of ['kVA', 'COP', 'degrés-jours', 'talon', 'signature énergétique', 'consigne', 'climat égal', 'heures creuses'])
    check(await page.locator('#view dl.lexicon dt', { hasText: w }).count(), `${where} : « ${w} » absent du lexique`);
  const guide = await page.locator('#view a', { hasText: 'guide d’installation' }).getAttribute('href');
  check(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/main\/docs\/INSTALLER\.md$/.test(guide ?? ''), `${where} : lien du guide « ${guide} »`);
  for (const v of await seriousAxe(page)) errors.push(`${where} : axe ${v.id} → ${v.targets.join(' | ')}`);
  for (const m of await untermed(page)) errors.push(`${where} : « ${m.term} » sans définition touchable (${m.card})`);
}

try {
  // ------------------------------------------------------------ full view, phone width
  const full = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await full.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`exception : ${e.message}`));
  await openDemo(page, base, null, 'accueil');
  for (const m of await untermed(page)) errors.push(`Accueil : « ${m.term} » sans définition touchable (${m.card})`);

  // a term of the Accueil, touched: its definition is painted beside it, then hidden again
  const btn = page.locator('#view button.term').first();
  check(await btn.count(), 'Accueil : aucun terme touchable');
  const id = await btn.getAttribute('aria-controls');
  await btn.click();
  await frames(page);
  check((await btn.getAttribute('aria-expanded')) === 'true', 'Accueil : le terme touché ne s’ouvre pas');
  const painted = await page.evaluate((id) => {
    const def = document.getElementById(id);
    def.scrollIntoView({ block: 'center' });
    const r = def.getClientRects()[0];
    if (!r) return false;
    const hit = document.elementFromPoint(r.left + Math.min(r.width, 20) / 2, r.top + r.height / 2);
    return !!hit && def.contains(hit);
  }, id);
  check(painted, 'Accueil : la définition ouverte n’est pas peinte');
  await btn.click();
  await frames(page);
  check(await page.locator(`[id="${id}"]`).isHidden(), 'Accueil : la définition ne se referme pas');

  // a number and its unit made touchable stay on one line (#389): each is squeezed into a box one
  // character wide, where any break allowed between the number and the term would be taken
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await goto(page, 'historique');
  const split = await page.evaluate(() =>
    [...document.querySelectorAll('#view .term-wrap')]
      .filter((w) => w.previousSibling?.nodeType === 3 && /\d[  ]$/.test(w.previousSibling.nodeValue) && w.getClientRects().length)
      .map((w) => {
        const box = w.parentElement;
        const keep = box.style.width;
        box.style.width = '1ch';
        const number = document.createRange();
        number.setStart(w.previousSibling, Math.max(0, w.previousSibling.length - 2));
        number.setEnd(w.previousSibling, w.previousSibling.length - 1);
        // one line: the middle of the term is within the height of the last digit (a button's box
        // and a text's box do not start at the same pixel)
        const n = number.getClientRects()[0];
        const t = w.querySelector('.term').getBoundingClientRect();
        const same = !!n && t.top + t.height / 2 > n.top && t.top + t.height / 2 < n.bottom;
        box.style.width = keep;
        return [`${w.previousSibling.nodeValue.slice(-8)}${w.querySelector('.term').textContent}`, same];
      }),
  );
  check(split.length, 'Historique : aucun nombre suivi d’un terme touchable');
  for (const [t, same] of split) check(same, `« ${t} » : le nombre et son unité sur deux lignes`);
  await goto(page, 'accueil');

  // #1198: « Fiche de reprise » from ⚙, on two A4 pages: the demo has every account, the font is
  // the widest one (A6) and the margins are wide (15 mm)
  await gesture(page, 'header a[href="#parametres"]', 'parametres');
  await gesture(page, '#view a[href="#parametres-reprise"]', 'parametres-reprise');
  await page.waitForSelector('#handover-accounts table');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(over <= 1, `Fiche de reprise (360 px, 200 %) : défilement horizontal de ${over} px`);
  for (const v of await seriousAxe(page)) errors.push(`Fiche de reprise : axe ${v.id} → ${v.targets.join(' | ')}`);
  check(!(await page.locator('#view :is(input, textarea, [contenteditable])').count()), 'Fiche de reprise : un champ de saisie sur la page');
  await page.evaluate(() => (window.print = () => (window.printAsked = true)));
  await page.click('#handover-print');
  check(await page.evaluate(() => window.printAsked), 'Fiche de reprise : « Imprimer / PDF » n’imprime pas');
  // the paper is not read at 200 %: the ordinary size, in DejaVu Sans, from the full and the simple view
  for (const isSimple of [false, true]) {
    const view = isSimple ? 'vue simple' : 'vue complète';
    const own = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await seedStorage(own, { 'state:demo': JSON.stringify({ simple: isSimple }) });
    const paper = await own.newPage();
    await openDemo(paper, base, null, 'parametres-reprise');
    await paper.waitForSelector('#handover-accounts table');
    check((await paper.evaluate(() => document.body.classList.contains('simple-nav'))) === isSimple, `Fiche de reprise : ${view} non appliquée`);
    await paper.addStyleTag({ content: "* { font-family: 'DejaVu Sans' !important; }" });
    const margin = { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' };
    const pdf = await paper.pdf({ format: 'A4', margin, path: process.env.HANDOVER_PDF && `${process.env.HANDOVER_PDF}-${isSimple ? 'simple' : 'complete'}.pdf` });
    const sheets = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
    check(sheets === 2, `Fiche de reprise (${view}) : ${sheets} page(s) A4 à l’impression, 2 attendues`);
    // the width of the sheet between its margins: 180 mm
    await paper.setViewportSize({ width: 680, height: 1009 });
    await paper.emulateMedia({ media: 'print' });
    const sheet = await paper.evaluate(() => ({
      title: !!document.querySelector('.handover-title').getClientRects().length,
      line: document.querySelector('#handover-phrase .handwrite').getBoundingClientRect().height,
      cut: [...document.querySelectorAll('#handover td, #handover th, #handover p, #handover li')].filter((e) => e.getBoundingClientRect().right > 681).map((e) => e.textContent.slice(0, 30)),
      screenOnly: [...document.querySelectorAll('#view .no-print, header, nav, main > :not(#view)')].filter((e) => e.getClientRects().length).length,
    }));
    check(sheet.title && sheet.line >= 30 && !sheet.cut.length && !sheet.screenOnly, `Fiche de reprise imprimée (${view}) : ${JSON.stringify(sheet)}`);
    await own.close();
  }
  await goto(page, 'accueil');

  // two gestures from the Accueil: ⚙, then « Aide et lexique »
  await gesture(page, 'header a[href="#parametres"]', 'parametres');
  await gesture(page, '#view a[href="#parametres-aide"]', 'parametres-aide');
  await helpPage(page, 'vue complète');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(wide <= 1, `Aide et lexique (360 px, 200 %) : défilement horizontal de ${wide} px`);
  await full.close();

  // ------------------------------------------------------------ simple view
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  await seedStorage(ctx, { 'state:demo': JSON.stringify({ simple: true }) });
  const simple = await ctx.newPage();
  simple.on('console', (m) => m.type() === 'error' && errors.push(`console (vue simple) : ${m.text()}`));
  await openDemo(simple, base, null, 'accueil');
  check(await simple.evaluate(() => document.body.classList.contains('simple-nav')), 'vue simple non appliquée');
  await gesture(simple, 'header a[href="#parametres"]', 'parametres');
  await gesture(simple, '#view a[href="#parametres-aide"]', 'parametres-aide');
  await helpPage(simple, 'vue simple');
  await goto(simple, 'aide');
  await gesture(simple, '#view a[href="#parametres-aide"]', 'parametres-aide');
  await ctx.close();
} finally {
  await browser.close();
  stop();
}

if (errors.length) {
  console.error(`Aide et lexique : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Aide et lexique : OK');
