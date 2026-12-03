// #725: the day an alert « ⚠️ Jour inhabituel » links to, on the demo. Checked:
// - « Jours inhabituels » without a day says nothing of one; each listed day links to its address;
// - touching a day (a click, as a person would) opens « #historique-jours-<day> », where the day, the
//   room furthest from its habit under its real name (never an id: the public issue names none) and
//   the gap are PAINTED (elementFromPoint once scrolled into view), not only in the DOM;
// - the link of the issue opened directly gives the same; a day that is not unusual says so;
// - axe clean, nothing of the card sticks out at 360 px with text at 200 % (DejaVu Sans, the CI's font).
// Run after `npm run build`: node e2e/jour-inhabituel.mjs   (port E2E_PORT)
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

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
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect(); // a word may wrap: its first line
    if (r.width < 1 || r.height < 1) return 'vide';
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    return hit && (hit === el || el.contains(hit)) ? 'peint' : `recouvert par ${hit?.tagName ?? 'rien'}`;
  }, css);

/** Polls until every selector is painted (a layout still settling is not a failure, A3). */
async function allPainted(selectors) {
  let state = ['?'];
  for (let i = 0; i < 20 && state.some((s) => s !== 'peint'); i++) {
    if (i) await frames(page);
    state = await Promise.all(selectors.map(painted));
  }
  return state;
}

const ROOM = '#unusual-focus .unusual-room strong';

try {
  await openDemo(page, base);
  await goto(page, 'historique-jours');
  check((await page.locator('#unusual-focus').count()) === 0, 'sans jour demandé : un détail de jour affiché');
  const days = await page.locator('#unusual-card tbody tr td:first-child a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  check(days.length > 0 && days.every((h) => /^#historique-jours-\d{4}-\d{2}-\d{2}$/.test(h ?? '')), `jours listés sans lien vers leur détail : ${days.join(', ')}`);

  // 1. Touch the days, one after the other, until one names a room (the demo has some, above and below)
  let named = null;
  for (let i = 0; i < Math.min(days.length, 6) && !named; i++) {
    await goto(page, 'historique-jours');
    await page.locator('#unusual-card tbody tr td:first-child a').nth(i).click();
    await ready(page);
    const hash = await page.evaluate(() => location.hash);
    check(hash === days[i], `jour touché : adresse ${hash}, attendue ${days[i]}`);
    const state = await allPainted(['#unusual-focus']);
    check(state[0] === 'peint', `${days[i]} : détail du jour non peint (${state[0]})`);
    const text = await page.locator('#unusual-focus').innerText();
    check(/Le jour signalé/.test(text) && /attendus à cette température, soit [+−]/.test(text), `${days[i]} : jour et écart absents (${text})`);
    check((await page.locator('#unusual-card a[aria-current="true"]').getAttribute('href')) === days[i], `${days[i]} : la ligne du jour n’est pas marquée`);
    if ((await page.locator(ROOM).count()) > 0) named = days[i];
  }
  check(!!named, 'aucun jour inhabituel de la démo ne nomme de pièce');
  if (named) {
    const [room] = await allPainted([ROOM]);
    check(room === 'peint', `${named} : pièce non peinte (${room})`);
    const name = (await page.locator(ROOM).innerText()).trim();
    check(name.length > 1 && !/^r-/.test(name), `${named} : la pièce est un identifiant, pas son nom (${name})`);
    const said = await page.locator('#unusual-focus .unusual-room').innerText();
    check(/pour .* attendus \([+−]/.test(said), `${named} : écart de la pièce absent (${said})`);
    for (const v of await seriousAxe(page)) errors.push(`jour inhabituel : axe ${v.id} → ${v.targets.join(' | ')}`);

    // 2. The link of the issue, opened directly
    const fresh = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const other = await fresh.newPage();
    other.on('console', (m) => m.type() === 'error' && errors.push(`console (lien direct) : ${m.text()}`));
    await openDemo(other, base, null, named.slice(1));
    const direct = await other.evaluate(() => ({ hash: location.hash, room: document.querySelector('#unusual-focus .unusual-room strong')?.textContent ?? '' }));
    check(direct.hash === named && direct.room.length > 1, `lien de l’issue ouvert directement : ${JSON.stringify(direct)}`);
    await fresh.close();
  }

  // 3. A day that is not unusual says so, plainly
  await goto(page, 'historique-jours-2000-01-03');
  const plain = await page.locator('#unusual-focus').innerText();
  check(/n’est pas jugé inhabituel/.test(plain), `jour ordinaire : rien ne le dit (${plain})`);

  // 4. 360 px, text at 200 %, DejaVu Sans (A6): nothing of the card sticks out of the window
  if (named) {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    await goto(page, named.slice(1));
    let out = ['?'];
    for (let i = 0; i < 20 && out.length; i++) {
      if (i) await frames(page);
      out = await page.evaluate(() =>
        [...document.querySelectorAll('#unusual-focus *')]
          .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
          .slice(0, 3),
      );
    }
    check(!out.length, `détail du jour à 360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
    const [small] = await allPainted([ROOM]);
    check(small === 'peint', `360 px, 200 % : pièce non peinte (${small})`);
  }
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Jour inhabituel : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Jour inhabituel : OK');
