// #1197: « Pièces trop chaudes l'été », in Pièces › Air et confort, on the demo (its hot spells:
// collector/demo.py HEAT_SPELLS). Checked:
// - the card comes on demand (its code is not fetched before its page is opened) and is reached from
//   Air et confort, its first lines PAINTED (elementFromPoint);
// - the demo ends in November: the page says « Hors été », then shows the last summer;
// - per room: hours by day and by night, the highest temperature, the gap with outdoors at the end of
//   the night, the days read; the rooms without an hourly reading are named, never shown at 0 h;
// - against the previous summer, on the same days; the values of the chart say the same totals;
// - the household view shows « Chambres » and names no bedroom;
// - the simple view shows the same page;
// - axe in light and dark; at 360 px with the text at 200 % (DejaVu Sans) nothing sticks out, the
//   tables read as cards, the targets hold, the folds open from the keyboard.
// Run after `npm run build`: node e2e/ete.mjs   (port E2E_PORT)
import { chromium } from 'playwright';
import { smallTargets } from './cibles.mjs';
import { frames, goto, openDemo, ready, seedStorage, seriousAxe, startPreview } from './lib.mjs';

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4214));
const browser = await chromium.launch();
const FONT = 'html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }';
const CARD = '#summer-card';

const painted = (p, css) =>
  p.evaluate((css) => {
    const el = document.querySelector(css);
    if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    const r = el.getClientRects()[0];
    const hit = r && document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  }, css);
const fetched = (p) => p.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/summer-[^/]*\.js/.test(r.name)));
/** The rows of the tables of the card, outside the folds. */
const tables = (p) =>
  p.evaluate((css) => [...document.querySelectorAll(`${css} > .table-wrap`)].map((t) => [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.cells].map((c) => c.textContent.replace(/\s/g, ' ').trim()))), CARD);
const hours = (s) => Number(/^(\d+) h$/.exec(s ?? '')?.[1] ?? NaN);
async function open(p, route = 'confort-ete') {
  await goto(p, route);
  await p.waitForSelector(`${CARD} table`, { timeout: 30000 });
  await ready(p);
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`erreur de page : ${e.message}`));
  await openDemo(page, base);
  await goto(page, 'confort');
  check(!(await fetched(page)), 'la carte est chargée avant l’ouverture de sa page');
  await page.locator('#comfort-more a[href="#confort-ete"]').click();
  await page.waitForSelector(`${CARD} table`, { timeout: 30000 });
  await ready(page);
  check(await fetched(page), 'le fichier de la carte n’est pas un morceau à part (summer-….js)');
  for (const css of ['#summer-season', '#summer-verdict', `${CARD} > .table-wrap tbody td`, '#summer-chart canvas']) check(await painted(page, css), `${css} : non peint`);
  check(/Hors été/.test(await page.locator('#summer-season').innerText()), 'la démo finit en novembre : la page ne dit pas « Hors été »');

  const [main, versus] = await tables(page);
  check(main?.map((r) => r[0]).join() === 'Chambre enfant,Salon', `pièces relevées : ${main?.map((r) => r[0])}`);
  for (const [name, day, night, max, gap, read] of main ?? []) {
    check(hours(day) > 0 && hours(night) > 0, `${name} : ${day} le jour, ${night} la nuit pendant l’épisode de chaleur`);
    check(/^(29|3\d),\d °C, le \d+ juillet$/.test(max), `${name} : la plus haute « ${max} »`);
    check(/^[+−]\d+,\d °C$/.test(gap), `${name} : écart en fin de nuit « ${gap} »`);
    check(/^107 sur 107 \(station\)$/.test(read), `${name} : jours relevés « ${read} »`);
  }
  check(hours(main?.[0][1]) > hours(main?.[1][1]), 'la pièce la plus chaude n’est pas la première');
  const silent = await page.locator('#summer-silent').innerText();
  for (const name of ['Cuisine', 'Chambre parentale', 'Salle de bain', 'Bureau']) check(silent.includes(name), `« ${silent} » ne nomme pas ${name}`);
  for (const row of versus ?? []) {
    const own = main.find((r) => r[0] === row[0]);
    check(row[2] === own?.[1] && row[4] === own?.[2] && row[5] === '107', `${row[0]} : comparaison ${row.join(' | ')}, tableau ${own?.join(' | ')}`);
  }
  check(versus?.length === 2 && hours(versus[0][1]) > 0 && hours(versus[0][1]) < hours(versus[0][2]), `été précédent : ${versus?.[0]?.join(' | ')}`);

  // the values of the chart add up to the table
  await page.locator(`${CARD} details[data-values] summary`).click();
  const sum = await page.evaluate((css) => [...document.querySelectorAll(`${css} details[data-values] tbody tr`)].reduce((s, tr) => s + Number.parseInt(tr.cells[1].textContent, 10), 0), CARD);
  check(sum === hours(main?.[0][1]) + hours(main?.[0][2]), `valeurs du graphique : ${sum} h, tableau : ${main?.[0][1]} + ${main?.[0][2]}`);
  await page.locator(`${CARD} summary`, { hasText: 'Comment c’est compté' }).click();
  const how = await page.locator(`${CARD} details`, { hasText: 'Comment c’est compté' }).last().innerText();
  for (const want of ['RE2020', 'jamais compté comme un jour frais', 'module extérieur']) check(how.includes(want), `« Comment c’est compté » ne dit pas : ${want}`);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await frames(page);
    for (const v of await seriousAxe(page)) errors.push(`axe (1280 px, ${scheme}) ${v.id} → ${v.targets.join(' | ')}`);
  }

  // the household view: the bedrooms are one line
  await goto(page, 'parametres-affichage');
  await page.check('[data-toggle=household]');
  await ready(page);
  await open(page);
  const text = await page.locator(CARD).innerText();
  check((await tables(page))[0].some((r) => r[0] === 'Chambres') && !/Chambre (enfant|parentale)/.test(text), 'vue foyer : une chambre est nommée, ou « Chambres » manque');
  await context.close();

  // a phone, 360 px, text at 200 %
  const small = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
  const phone = await small.newPage();
  phone.on('console', (m) => m.type() === 'error' && errors.push(`console (360 px) : ${m.text()}`));
  await openDemo(phone, base, null, 'confort-ete');
  await phone.addStyleTag({ content: `html { font-size: 200% !important; } ${FONT}` });
  await phone.waitForSelector(`${CARD} table`, { timeout: 30000 });
  await ready(phone);
  const fold = phone.locator(`${CARD} summary`, { hasText: 'Comment c’est compté' });
  await fold.focus();
  await phone.keyboard.press('Enter');
  check(await fold.evaluate((s) => s.parentElement.open), 'le repli ne s’ouvre pas au clavier');
  let wide = ['?'];
  for (let i = 0; i < 20 && wide.length; i++) {
    if (i) await frames(phone);
    wide = await phone.evaluate(
      (css) =>
        [...document.querySelectorAll(`${css}, ${css} *`)]
          .filter((el) => !el.closest('thead, details[data-values] .table-wrap > *') && // the day by day table scrolls in its own frame
            el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className}`)
          .slice(0, 3),
      CARD,
    );
  }
  check(!wide.length, `360 px, texte 200 % : dépasse de l’écran : ${wide.join(', ')}`);
  check(await phone.evaluate((css) => getComputedStyle(document.querySelector(`${css} > .table-wrap tbody tr`)).display === 'block' && document.documentElement.scrollWidth <= window.innerWidth + 1, CARD), '360 px : le tableau ne se lit pas en fiches');
  for (const t of await smallTargets(phone, { root: CARD })) errors.push(`360 px, 200 % : cible trop petite ${t.path} « ${t.label} » (${t.w} × ${t.h}, il en faut ${t.need})`);
  for (const v of await seriousAxe(phone)) errors.push(`axe (360 px, 200 %) ${v.id} → ${v.targets.join(' | ')}`);
  await small.close();

  // the simple view (larger text): the same page, readable
  const plain = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
  await seedStorage(plain, { 'state:demo': JSON.stringify({ simple: true }) });
  const near = await plain.newPage();
  await openDemo(near, base, null, 'confort-ete');
  await near.waitForSelector(`${CARD} table`, { timeout: 30000 });
  await ready(near);
  check(await near.evaluate(() => document.body.classList.contains('simple-nav')), 'vue simple : non active');
  check(await painted(near, '#summer-verdict'), 'vue simple : première phrase non peinte');
  check(await near.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'vue simple : la page défile de côté');
  for (const v of await seriousAxe(near)) errors.push(`axe (vue simple) ${v.id} → ${v.targets.join(' | ')}`);
  await plain.close();
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Pièces trop chaudes l'été : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log("Pièces trop chaudes l'été : OK");
