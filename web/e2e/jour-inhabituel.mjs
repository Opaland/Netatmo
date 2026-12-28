// #725: the day an alert « ⚠️ Jour inhabituel » links to, on the demo. Checked:
// - « Jours inhabituels » without a day says nothing of one; each listed day links to its address;
// - touching a day (a click, as a person would) opens « #historique-jours-<day> », where the day, the
//   room furthest from its habit under its real name (never an id: the public issue names none) and
//   the gap are PAINTED (elementFromPoint once scrolled into view), not only in the DOM;
// - the link of the issue opened directly gives the same; a day that is not unusual says so;
// - axe clean, nothing of the card sticks out at 360 px with text at 200 % (DejaVu Sans, the CI's font);
// - #720 « Pourquoi ce jour-là ? »: on the day the AI explained (the demo's, collector/demo.py
//   `day_note`), the card, its tag « rédigée par l'IA » and « Les chiffres font foi » are painted, the
//   rooms under their real names; on a day without a text, nothing; on Accueil the day after (fixture
//   « jour-explique-hier »: yesterday explained), the card links to the day; the plain demo's Accueil
//   (its last day not explained) shows none.
// - #726 « Cette semaine » on the Accueil: folded at first (the Accueil holds in three screens, #311);
//   open, its kWh, cost and gap « à climat égal » are painted (iPhone 13; 360 px with text at 200 %,
//   nothing sticks out; axe); the demo's week has no unusual day and says so; on « jour-explique-hier »
//   the unusual day of yesterday is listed and its link leads to the day.
// Run after `npm run build`: node e2e/jour-inhabituel.mjs   (port E2E_PORT)
import { chromium, devices } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4199));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));

/** Is the element's text painted where it is (its centre, once scrolled into view, hits it)? */
const paintedOn = (p, css) =>
  p.evaluate((css) => {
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
  return paintedIn(page, selectors);
}
/** The same, on another page `p` (one painted after the other: each is scrolled into view). */
async function paintedIn(p, selectors) {
  let state = ['?'];
  for (let i = 0; i < 20 && state.some((s) => s !== 'peint'); i++) {
    if (i) await frames(p);
    state = [];
    for (const css of selectors) state.push(await paintedOn(p, css));
  }
  return state;
}

const ROOM = '#unusual-focus .unusual-room strong';
// #720: the day of the demo the AI explained (collector/demo.py day_note: its latest unusual day)
const NOTED = '2026-03-29';
const NOTE = ['#day-note h3', '#day-note .tag', '#day-note .day-note-trust', '#day-note .md p'];

/** The card of the day: what is painted and what it says, once the texts are loaded (A3). */
async function noteState(p = page) {
  return p.evaluate(() => {
    const el = document.getElementById('day-note');
    return el ? { title: el.querySelector('h2, h3')?.textContent ?? '', tag: el.querySelector('.tag')?.textContent ?? '', text: el.innerText } : null;
  });
}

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

  // 5. #720: « Pourquoi ce jour-là ? » on the day the AI explained, painted, and only there
  await goto(page, `historique-jours-${NOTED}`);
  const shown = await allPainted(['#unusual-focus', ...NOTE]);
  check(shown.every((s) => s === 'peint'), `${NOTED} : carte « Pourquoi ce jour-là ? » non peinte (${shown.join(', ')})`);
  const note = await noteState();
  check(note?.title === 'Pourquoi ce jour-là\u202f?' && note.tag === "rédigée par l'IA", `${NOTED} : titre ou étiquette de la carte (${JSON.stringify(note)})`);
  check(/Les chiffres font foi/.test(note?.text ?? ''), `${NOTED} : « Les chiffres font foi » absent`);
  check(/Bureau/.test(note?.text ?? '') && !/Pièce [A-Z]\b/.test((note?.text ?? '').split('Voir exactement')[0]), `${NOTED} : le texte ne nomme pas les pièces par leur nom (${note?.text})`);
  const order = await page.evaluate(() => {
    const f = document.getElementById('unusual-focus'), n = document.getElementById('day-note');
    return !!(f && n && f.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  check(order, `${NOTED} : la carte ne suit pas « Le jour signalé »`);
  for (const v of await seriousAxe(page)) errors.push(`pourquoi ce jour-là : axe ${v.id} → ${v.targets.join(' | ')}`);
  if (named && named.slice(18) !== NOTED) {
    await goto(page, named.slice(1));
    check((await page.locator('#unusual-focus').count()) === 1 && (await page.locator('#day-note').count()) === 0, `${named} : une carte « Pourquoi ce jour-là ? » sans texte`);
  }
  await goto(page, 'accueil');
  check((await page.locator('#day-note').count()) === 0, 'Accueil de la démo : une carte « Pourquoi ce jour-là ? » pour un jour non expliqué');

  // 6. Accueil the day after (fixture « jour-explique-hier »), then its link to the day
  {
    const fresh = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const other = await fresh.newPage();
    other.on('console', (m) => m.type() === 'error' && errors.push(`console (jour-explique-hier) : ${m.text()}`));
    await openDemo(other, base, 'jour-explique-hier');
    let home = null;
    for (let i = 0; i < 20 && !home; i++) {
      if (i) await frames(other);
      home = await noteState(other);
    }
    const yesterday = await other.evaluate(() => document.querySelector('#day-note a[href^="#historique-jours-"]')?.getAttribute('href') ?? '');
    check(home?.title === 'Pourquoi ce jour-là\u202f?' && home.tag === "rédigée par l'IA" && /Les chiffres font foi/.test(home.text), `Accueil le lendemain : carte absente ou incomplète (${JSON.stringify(home)})`);
    check(/Salon/.test(home?.text ?? '') && /^#historique-jours-\d{4}-\d{2}-\d{2}$/.test(yesterday), `Accueil le lendemain : texte ou lien (${yesterday})`);
    const paintedHome = await other.evaluate(() => {
      const el = document.querySelector('#day-note .day-note-trust');
      if (!el) return 'absent';
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
      return hit && (hit === el || el.contains(hit)) ? 'peint' : 'recouvert';
    });
    check(paintedHome === 'peint', `Accueil le lendemain : « Les chiffres font foi » non peint (${paintedHome})`);
    for (const v of await seriousAxe(other)) errors.push(`Accueil, pourquoi ce jour-là : axe ${v.id} → ${v.targets.join(' | ')}`);
    if (yesterday) {
      await other.locator('#day-note a[href^="#historique-jours-"]').click();
      await ready(other);
      const there = await other.evaluate(() => ({ hash: location.hash, focus: !!document.getElementById('unusual-focus'), note: !!document.getElementById('day-note') }));
      check(there.hash === yesterday && there.focus && there.note, `Accueil → jour signalé : ${JSON.stringify(there)}`);
    }
    await fresh.close();
  }

  // 7. #726: « Cette semaine » on the Accueil, folded under the tiles; open, its figures are painted;
  // the unusual day of the week (fixture « jour-explique-hier »: yesterday) is listed with its link
  for (const [fixture, opts, big] of [
    [null, { ...devices['iPhone 13'], deviceScaleFactor: 1 }, false],
    [null, { viewport: { width: 360, height: 800 }, hasTouch: true }, true],
    ['jour-explique-hier', { viewport: { width: 1280, height: 900 } }, false],
  ]) {
    const where = `Cette semaine (${fixture ?? 'démo'}${big ? ', 360 px, texte 200 %' : ''})`;
    const fresh = await browser.newContext(opts);
    const other = await fresh.newPage();
    other.on('console', (m) => m.type() === 'error' && errors.push(`console (${where}) : ${m.text()}`));
    await openDemo(other, base, fixture);
    if (big) {
      await other.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
      await frames(other);
    }
    const card = other.locator('#week-card');
    check((await card.count()) === 1, `${where} : carte absente de l’Accueil`);
    if (!(await card.count())) {
      await fresh.close();
      continue;
    }
    check(!(await card.evaluate((d) => d.open)), `${where} : la carte est ouverte d’emblée (l’Accueil tient en trois écrans, #311)`);
    check((await paintedIn(other, ['#week-card > summary h2']))[0] === 'peint', `${where} : titre non peint`);
    await other.locator('#week-card > summary').click();
    const shown = await paintedIn(other, ['#week-card .week-figures b', '#week-card .week-climate .delta']);
    check(shown.every((s) => s === 'peint'), `${where} : chiffres non peints (${shown.join(', ')})`);
    const text = await card.innerText();
    check(/^du \d/m.test(text) && /kWh/.test(text) && /au prix du contrat, hors abonnement/.test(text), `${where} : kWh ou coût absents (${text})`);
    check(/vs les mêmes jours de \d{4}, à climat égal|pas de comparaison/.test(text), `${where} : écart à climat égal absent (${text})`);
    // #799: the days to come, in the same fold: kWh expected and their range, or the reason there is none
    check(/Les jours qui viennent\s+du \d[\s\S]*kWh de chauffage attendus[\s\S]*neuf fois sur dix/.test(text) || /Jours à venir\s: /.test(text), `${where} : jours à venir absents (${text})`);
    // #1123: what was sent to the AI, opened from the demo's note (the block also stays in the window at 200 %)
    if (!fixture) {
      await other.locator('#week-note details > summary').click();
      const sent = await other.locator('#week-note .facts-json').textContent();
      check(/"outils"[\s\S]*pieces_de_la_semaine/.test(sent), `${where} : réponses des outils non montrées (${sent?.slice(0, 80)})`);
    }
    const listed = await other.evaluate(() => [...document.querySelectorAll('#week-card .week-unusual a')].map((a) => a.getAttribute('href')));
    if (fixture) {
      const yesterday = await other.evaluate(() => document.querySelector('#day-note a[href^="#historique-jours-"]')?.getAttribute('href') ?? '');
      check(!!yesterday && listed.includes(yesterday), `${where} : le jour inhabituel d’hier n’est pas listé (${listed.join(', ')} ; hier : ${yesterday})`);
      if (listed.length) {
        await other.locator('#week-card .week-unusual a').first().click();
        await ready(other);
        const there = await other.evaluate(() => ({ hash: location.hash, focus: !!document.getElementById('unusual-focus') }));
        check(there.hash === listed[0] && there.focus, `${where} → jour signalé : ${JSON.stringify(there)}`);
      }
    } else check(!listed.length && /Aucun jour inhabituel/.test(text), `${where} : jours inhabituels de la démo (${listed.join(', ')})`);
    if (big) {
      let out = ['?'];
      for (let i = 0; i < 20 && out.length; i++) {
        if (i) await frames(other);
        out = await other.evaluate(() =>
          [...document.querySelectorAll('#week-card, #week-card *')]
            .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
            .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
            .slice(0, 3),
        );
      }
      check(!out.length, `${where} : dépasse de l’écran : ${out.join(', ')}`);
    }
    if (!fixture && !big) for (const v of await seriousAxe(other)) errors.push(`${where} : axe ${v.id} → ${v.targets.join(' | ')}`);
    await fresh.close();
  }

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
  // #720: the card of the explained day, at 360 px and text 200 %
  await goto(page, `historique-jours-${NOTED}`);
  let wide = ['?'];
  for (let i = 0; i < 20 && wide.length; i++) {
    if (i) await frames(page);
    wide = await page.evaluate(() =>
      [...document.querySelectorAll('#day-note, #day-note *:not(pre):not(pre *)')]
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    );
  }
  check(!wide.length, `« Pourquoi ce jour-là ? » à 360 px, texte 200 % : dépasse de l’écran : ${wide.join(', ')}`);
  const small = await allPainted(NOTE);
  check(small.every((s) => s === 'peint'), `360 px, 200 % : carte non peinte (${small.join(', ')})`);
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
