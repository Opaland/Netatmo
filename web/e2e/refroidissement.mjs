// #804: « Vitesse de refroidissement des pièces », in Historique › « Le logement face au froid », on
// the demo (whose rooms cool at known time constants, collector/demo.py COOLING_TAU). Checked:
// - the card comes on demand: its code is not fetched before the page is opened (AGENTS.md §8);
// - from Historique, « Le logement face au froid » leads to the card, PAINTED (elementFromPoint);
// - the rooms are ranked from the one that loses heat the fastest to the slowest, each figure within
//   10 % of the demo's truth (10 / time constant), the first line names the fastest and the slowest;
// - the kitchen (radiator stopped: no night to read) says « pas assez de nuits », never a figure;
// - each room links to its page; the detail gives the time constant; « Comment c'est calculé »
//   writes the three traps (rooms next door, sun, unheated room);
// - axe clean; at 360 px with the text at 200 % (DejaVu Sans, the CI's font) nothing of the card
//   sticks out and the table reads as cards (#914); the targets are large enough (cibles.mjs).
// Run after `npm run build`: node e2e/refroidissement.mjs   (port E2E_PORT)
import { chromium } from 'playwright';
import { smallTargets } from './cibles.mjs';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4212));
const browser = await chromium.launch();

// collector/demo.py COOLING_TAU, hours, for the rooms whose radiator runs (the kitchen's is stopped)
const TRUTH = [
  ['Chambre parentale', 22],
  ['Salle de bain', 28],
  ['Chambre enfant', 36],
  ['Bureau', 45],
  ['Salon', 60],
];
const FONT = 'html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }';
const fr = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));

/** Is the element painted where it is (its centre, once scrolled into view, hits it)? */
const paintedOn = (p, css) =>
  p.evaluate((css) => {
    const el = document.querySelector(css);
    if (!el) return 'absent';
    el.scrollIntoView({ block: 'center' });
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return 'vide';
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    return hit && (hit === el || el.contains(hit)) ? 'peint' : `recouvert par ${hit?.tagName ?? 'rien'}`;
  }, css);
async function painted(p, selectors) {
  let state = ['?'];
  for (let i = 0; i < 20 && state.some((s) => s !== 'peint'); i++) {
    if (i) await frames(p);
    state = [];
    for (const css of selectors) state.push(await paintedOn(p, css));
  }
  return state;
}
const coolingFetched = (p) => p.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/cooling-[^/]*\.js/.test(r.name)));
/** The rows of the main table: [room, loss cell, range cell, nights cell, link]. */
const rows = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll('#cooling-card > .table-wrap tbody tr')].map((tr) => [...[...tr.cells].map((c) => c.textContent.trim()), tr.cells[0].querySelector('a')?.getAttribute('href') ?? '']),
  );

try {
  // 1. Desktop: the path from Historique, the ranking and its figures
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`erreur de page : ${e.message}`));
  await openDemo(page, base);
  await goto(page, 'historique');
  check(!(await coolingFetched(page)), 'la carte est chargée avant l’ouverture de sa page (elle doit venir à la demande)');
  await page.locator('#history-more a[href="#historique-froid"]').click();
  await ready(page);
  await page.waitForSelector('#cooling-card table', { timeout: 30000 });
  await ready(page);
  check(await coolingFetched(page), 'le fichier de la carte n’est pas un morceau à part (nom attendu : cooling-….js)');
  const shown = await painted(page, ['#cooling-card h2', '#cooling-verdict', '#cooling-card .counted', '#cooling-card > .table-wrap tbody tr:first-child td:first-child a']);
  check(shown.every((s) => s === 'peint'), `carte non peinte (${shown.join(', ')})`);

  const table = await rows(page);
  check(JSON.stringify(table.map((r) => r[0])) === JSON.stringify([...TRUTH.map(([n]) => n), 'Cuisine']), `classement : ${table.map((r) => r[0]).join(' > ')}`);
  let before = Infinity;
  for (const [name, tau] of TRUTH) {
    const row = table.find((r) => r[0] === name);
    const m = /^([\d,]+)\s°C par heure$/.exec(row?.[1] ?? '');
    const loss = m ? fr(m[1]) : NaN;
    check(Math.abs(loss / (10 / tau) - 1) <= 0.1, `${name} : « ${row?.[1]} », attendu ${(10 / tau).toFixed(2)} °C par heure à 10 % près`);
    check(loss <= before, `${name} : ${loss} après ${before}, le classement ne descend pas`);
    before = loss;
    const range = /^([\d,]+)\s°C à ([\d,]+)\s°C$/.exec(row?.[2] ?? '');
    check(range && fr(range[1]) <= loss && loss <= fr(range[2]), `${name} : fourchette « ${row?.[2]} » autour de ${loss}`);
    check(Number(row?.[3]) >= 10, `${name} : ${row?.[3]} nuits lues, moins que le minimum`);
    check(/^#piece-/.test(row?.[4] ?? ''), `${name} : pas de lien vers sa fiche (${row?.[4]})`);
  }
  const kitchen = table.find((r) => r[0] === 'Cuisine');
  check(/^pas assez de nuits \(0 sur 10\)$/.test(kitchen?.[1] ?? '') && kitchen?.[2] === '—', `Cuisine (radiateur arrêté) : « ${kitchen?.[1]} » / « ${kitchen?.[2]} », attendu « pas assez de nuits », sans chiffre`);
  const verdict = await page.locator('#cooling-verdict').innerText();
  check(/^Chambre parentale perd le plus vite sa chaleur\s: 0,4\d\s°C par heure quand il fait 10\s°C de moins dehors/.test(verdict) && /2,\d fois plus vite que Salon/.test(verdict), `première phrase : « ${verdict} »`);
  const counted = await page.locator('#cooling-card .counted').innerText();
  check(/^Compté\s: nuits sans chauffe du \d+(er)? \S+ au \d+(er)? \S+ 2026/.test(counted), `période comptée : « ${counted} »`);

  const period = await page.locator('#cooling-card .card-period').innerText();
  check(/\d{4}/.test(period), `période de la carte : « ${period} »`);

  // 2. The detail and the method
  await page.locator('#cooling-card details summary', { hasText: 'Constante de temps' }).click();
  const detail = await page.evaluate(() => [...document.querySelectorAll('#cooling-card details .table-wrap tbody tr')].map((tr) => [...tr.cells].map((c) => c.textContent.trim())));
  for (const [name, tau] of TRUTH) {
    const h = fr(/^(\d+)\sh$/.exec(detail.find((r) => r[0] === name)?.[1] ?? '')?.[1]);
    check(Math.abs(h / tau - 1) <= 0.1, `${name} : constante de temps « ${detail.find((r) => r[0] === name)?.[1]} », attendue ${tau} h à 10 % près`);
  }
  check(detail.find((r) => r[0] === 'Cuisine')?.[1] === '—', 'Cuisine : une constante de temps sans nuit lue');
  await page.locator('#cooling-card details summary', { hasText: 'Comment c’est calculé' }).click();
  const how = await page.locator('#cooling-card details', { hasText: 'Comment c’est calculé' }).last().innerText();
  for (const trap of ['La chaleur des pièces voisines', 'Une pièce non chauffée à côté', 'Le soleil', 'médiane', 'fenêtre ouverte'])
    check(how.includes(trap), `« Comment c’est calculé » ne dit pas : ${trap}`);
  for (const v of await seriousAxe(page)) errors.push(`axe (1280 px) ${v.id} → ${v.targets.join(' | ')}`);

  // 3. A room's link leads to its page
  await page.locator('#cooling-card > .table-wrap tbody tr:first-child td:first-child a').click();
  await ready(page);
  const there = await page.evaluate(() => ({ page: document.getElementById('view')?.dataset.page ?? '', title: document.querySelector('h1')?.textContent ?? '' }));
  check(/^piece-/.test(there.page) && /Chambre parentale/.test(there.title), `lien de la pièce : ${JSON.stringify(there)}`);
  await context.close();

  // 4. A phone, 360 px, text at 200 %: nothing sticks out, the table reads as cards, the targets hold
  const small = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
  const phone = await small.newPage();
  phone.on('console', (m) => m.type() === 'error' && errors.push(`console (360 px) : ${m.text()}`));
  await openDemo(phone, base, null, 'historique-froid');
  await phone.addStyleTag({ content: `html { font-size: 200% !important; } ${FONT}` });
  await phone.waitForSelector('#cooling-card table', { timeout: 30000 });
  await ready(phone);
  for (const label of ['Constante de temps', 'Comment c’est calculé']) await phone.locator('#cooling-card details summary', { hasText: label }).click();
  let wide = ['?'];
  for (let i = 0; i < 20 && wide.length; i++) {
    if (i) await frames(phone);
    wide = await phone.evaluate(() =>
      [...document.querySelectorAll('#cooling-card, #cooling-card *')]
        .filter((el) => !el.closest('thead')) // read by a screen reader only when the table is in cards (style.css .table-stack)
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    );
  }
  check(!wide.length, `360 px, texte 200 % : dépasse de l’écran : ${wide.join(', ')}`);
  const cards = await phone.evaluate(() => {
    const tr = document.querySelector('#cooling-card > .table-wrap tbody tr');
    const td = tr?.cells[1];
    return { row: tr ? getComputedStyle(tr).display : '', label: td?.dataset.th ?? '', scroll: document.documentElement.scrollWidth - window.innerWidth };
  });
  check(cards.row === 'block' && cards.scroll <= 1 && cards.label === 'Perte à 10 °C d’écart avec dehors', `360 px : le tableau ne se lit pas en fiches (${JSON.stringify(cards)})`);
  const small1 = await painted(phone, ['#cooling-verdict', '#cooling-card > .table-wrap tbody tr:last-child td:nth-child(2)']);
  check(small1.every((s) => s === 'peint'), `360 px, 200 % : carte non peinte (${small1.join(', ')})`);
  for (const t of await smallTargets(phone, { root: '#cooling-card' })) errors.push(`360 px, 200 % : cible trop petite ${t.path} « ${t.label} » (${t.w} × ${t.h}, il en faut ${t.need})`);
  for (const v of await seriousAxe(phone)) errors.push(`axe (360 px, 200 %) ${v.id} → ${v.targets.join(' | ')}`);
  await small.close();
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Refroidissement des pièces : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Refroidissement des pièces : OK');
