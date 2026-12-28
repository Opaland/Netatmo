// #771 « Ma journée » (« #journee-AAAA-MM-JJ »), on the fixture « prises-meross » (the demo, its own Meross plugs replaced by three
// made-up Meross plugs, collector/fixtures.py: « Appareil 2 » offline 10, 11 and 12 days before the
// last day, « Appareil 3 » without any day). Checked:
// - reached from « Une journée » (Usages → Journée type) by a touch, and by its address opened directly;
// - the split of the day is PAINTED (elementFromPoint once scrolled into view): the Linky total, each
//   radiator under its name, the water heater, each plug, the rest; the lines plus the rest give the
//   Linky total to the rounding of the cells;
// - a plug without a reading that day says « non mesuré », never 0;
// - the half-hour curve, its « Voir les valeurs » table (48 half hours), the sentence on the plugs;
// - day before / after and the date picker change the address; a date that does not exist is no page;
// - entries from the signalled day (#725) and from the calendar;
// - axe clean; nothing sticks out at 360 px with text at 200 % (DejaVu Sans, the CI's font, A6).
// Run after `npm run build`: node e2e/journee.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, settled, startPreview, turn } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'prises-meross';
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

const minus = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/** Is the element painted where it is (its centre, once scrolled into view, hits it)? */
const painted = (p, css) =>
  p.evaluate((css) => {
    const el = typeof css === 'string' ? document.querySelector(css) : null;
    if (!el) return 'absent';
    el.scrollIntoView({ block: 'center' });
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return 'vide';
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
    return hit && (hit === el || el.contains(hit)) ? 'peint' : `recouvert par ${hit?.tagName ?? 'rien'}`;
  }, css);

/** The rows of the split, by their name (first cell's text before its note), painted or not (A3: polled). */
async function rows(p = page) {
  let out = null;
  for (let i = 0; i < 20 && !out; i++) {
    if (i) await frames(p);
    out = await p.evaluate(() => {
      const trs = [...document.querySelectorAll('#day-split tbody tr')];
      if (!trs.length) return null;
      return trs.map((tr, i) => {
        const cells = [...tr.cells];
        tr.scrollIntoView({ block: 'center' });
        const r = cells[0].getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 30), r.top + r.height / 2);
        return {
          i,
          name: cells[0].firstChild?.textContent?.trim() ?? '',
          note: cells[0].querySelector('small')?.textContent ?? '',
          kwh: (cells[1].firstChild?.textContent ?? '').trim(), // the energy (the cost is under it)
          painted: !!hit && tr.contains(hit),
        };
      });
    });
  }
  return out ?? [];
}
const num = (t) => (/kWh/.test(t) ? Number(t.replace(/[^\d,-]/g, '').replace(',', '.')) : null);

try {
  await openDemo(page, base, FIXTURE);

  // 1. From « Une journée » (Usages → Journée type), by a touch
  await goto(page, 'usages-journee');
  const link = page.locator('#curve-day-link');
  check((await link.count()) === 1, '« Une journée » : pas de lien vers Ma journée');
  const href = (await link.getAttribute('href')) ?? '';
  const picked = await page.locator('#curve-day').inputValue();
  check(href === `#journee-${picked}`, `« Une journée » : le lien (${href}) ne mène pas au jour affiché (${picked})`);
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await ready(page);
  check((await page.evaluate(() => location.hash)) === href, `touché : adresse ${await page.evaluate(() => location.hash)}`);
  check((await page.locator('#page-title').innerText()).trim() === 'Ma journée', 'titre de la page');
  const last = (await page.locator('#day-pick').getAttribute('max')) ?? '';

  // 2. The split of that day, painted, and the lines plus the rest = Linky
  const r1 = await rows();
  const byName = (list, n) => list.find((r) => r.name === n);
  for (const n of ['Compteur Linky', 'Radiateurs', 'Reste non mesuré', 'Appareil 1', 'Appareil 2'])
    check(byName(r1, n)?.painted, `${picked} : ligne « ${n} » absente ou non peinte (${JSON.stringify(byName(r1, n))})`);
  // m-6 (v3.2): the kitchen, switched off on purpose (a stove), is said so, as on Pièces
  const kitchen = byName(r1, 'Cuisine');
  check(/arrêté depuis le .*\(poêle\)/.test(kitchen?.note ?? '') && !/aucun relevé/.test(kitchen?.note ?? ''), `${picked} : radiateur arrêté, « ${kitchen?.note} »`);
  // the split is the content of the page: no row hidden in a frame that scrolls up and down
  const hidden = await page.evaluate(() => {
    const out = [];
    for (let el = document.querySelector('#day-split table'); el && el.id !== 'view'; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight - el.clientHeight > 1) out.push(el.scrollHeight - el.clientHeight);
    }
    return out;
  });
  check(!hidden.length, `${picked} : des lignes de la répartition cachées dans un cadre qui défile (${hidden.join(', ')} px)`);
  check(r1.some((r) => /radiateur/.test(r.note)) && r1.some((r) => /chauffe-eau/.test(r.note)), `${picked} : ni radiateur ni chauffe-eau sous son nom`);
  check(byName(r1, 'Appareil 3')?.kwh === 'non mesuré', `${picked} : la prise sans relevé ne dit pas « non mesuré » (${byName(r1, 'Appareil 3')?.kwh})`);
  {
    const linky = num(byName(r1, 'Compteur Linky')?.kwh ?? '');
    const lines = r1.filter((r) => r.name !== 'Compteur Linky' && r.name !== 'Radiateurs').map((r) => num(r.kwh));
    const sum = lines.reduce((s, v) => s + (v ?? 0), 0);
    // each cell is rounded to 0.1 kWh (or 1 kWh from 100): the sum is checked to that rounding
    check(linky !== null && Math.abs(sum - linky) <= 0.05 * (lines.length + 1) + 1e-9, `${picked} : lignes + reste = ${sum}, compteur ${linky}`);
  }
  for (const css of ['#day-total', '#day-share', '#day-curve-chart', '#day-curve-plugs']) {
    let s = '?';
    for (let i = 0; i < 20 && s !== 'peint'; i++) {
      if (i) await frames(page);
      s = await painted(page, css);
    }
    check(s === 'peint', `${picked} : ${css} non peint (${s})`);
  }
  check(/prises Meross et Shelly ne relèvent qu’un total par jour/.test(await page.locator('#day-curve-plugs').innerText()), 'la courbe ne dit pas que les prises n’y sont pas');
  // « Voir les valeurs » of the curve: 48 half hours
  const values = page.locator('#day-curve-card details[data-values]');
  check((await values.count()) === 1, 'courbe : pas de « Voir les valeurs »');
  if (await values.count()) {
    await values.locator('summary').click();
    check((await values.locator('tbody tr').count()) === 48, `courbe : ${await values.locator('tbody tr').count()} demi-heures dans « Voir les valeurs »`);
  }
  for (const v of await seriousAxe(page)) errors.push(`Ma journée : axe ${v.id} → ${v.targets.join(' | ')}`);

  // 3. A day « Appareil 2 » did not report (11 days before the last): « non mesuré », never 0
  const off = minus(last, 11);
  await goto(page, `journee-${off}`);
  const r2 = await rows();
  const a2 = byName(r2, 'Appareil 2');
  check(a2?.kwh === 'non mesuré' && a2.painted, `${off} : Appareil 2 sans relevé : « ${a2?.kwh} » (attendu « non mesuré », peint)`);
  check(/Appareil 2/.test(byName(r2, 'Reste non mesuré')?.note ?? ''), `${off} : le reste ne dit pas qu’il contient Appareil 2 (${byName(r2, 'Reste non mesuré')?.note})`);
  check(num(byName(r2, 'Appareil 1')?.kwh ?? '') > 0, `${off} : Appareil 1 mesuré absent`);

  // 4. Day before, day after, the date picker
  await page.locator('[data-day-nav="prev"]').click();
  await ready(page);
  check((await page.evaluate(() => location.hash)) === `#journee-${minus(off, 1)}`, `jour précédent : ${await page.evaluate(() => location.hash)}`);
  await page.locator('[data-day-nav="next"]').click();
  await ready(page);
  check((await page.evaluate(() => location.hash)) === `#journee-${off}`, `jour suivant : ${await page.evaluate(() => location.hash)}`);
  await page.locator('#day-pick').fill(minus(last, 3));
  await page.locator('#day-pick').dispatchEvent('change');
  await ready(page);
  check((await page.evaluate(() => location.hash)) === `#journee-${minus(last, 3)}`, `sélecteur de date : ${await page.evaluate(() => location.hash)}`);
  // #981: typed one digit at a time, the date opens its day once the field is left, not at each digit
  {
    const day = minus(last, 5);
    const at = await page.evaluate(() => location.hash);
    await page.locator('#day-pick').click({ position: { x: 14, y: 20 } });
    for (const d of day.slice(5, 7) + day.slice(8) + day.slice(0, 4)) {
      await page.keyboard.press(d);
      await turn(page); // typed slowly: what a digit starts has run before the next one
    }
    check((await page.evaluate(() => location.hash)) === at, 'date tapée : la page change avant la fin de la saisie');
    await page.keyboard.press('Enter');
    await ready(page);
    check((await page.evaluate(() => location.hash)) === `#journee-${day}`, `date tapée ${day} : ${await page.evaluate(() => location.hash)}`);
    // left by Tab, it opens its day too
    const other = minus(last, 6);
    await page.locator('#day-pick').click({ position: { x: 14, y: 20 } });
    for (const d of other.slice(5, 7) + other.slice(8) + other.slice(0, 4)) await page.keyboard.press(d);
    for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
    await settled(page);
    check((await page.evaluate(() => location.hash)) === `#journee-${other}`, `date tapée puis Tab : ${await page.evaluate(() => location.hash)}`);
    // left by a press, the press acts: the link followed wins, and so does the Back of the browser
    const type = async (d) => {
      await page.locator('#day-pick').click({ position: { x: 14, y: 20 } });
      for (const k of d.slice(5, 7) + d.slice(8) + d.slice(0, 4)) await page.keyboard.press(k);
    };
    const here = () => page.evaluate(() => `${location.hash} ${document.querySelector('#view').dataset.page}`);
    await type(day);
    const link = await page.locator('.tabs a[href="#pieces"]').boundingBox();
    await page.mouse.move(link.x + link.width / 2, link.y + link.height / 2);
    await page.mouse.down();
    await turn(page);
    await page.mouse.up();
    await settled(page);
    check((await here()) === '#pieces pieces', `date tapée puis clic sur Pièces : ${await here()}`);
    await goto(page, `journee-${other}`);
    await type(day);
    await page.goBack();
    await settled(page);
    check((await here()) === '#pieces pieces', `date tapée puis Retour : ${await here()}`);
    // a press that becomes a drag gives no click: the date typed opens its day all the same
    await goto(page, `journee-${other}`);
    await type(day);
    await page.evaluate(() => {
      const to = document.querySelector('.tabs a[href="#pieces"]');
      to.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      document.activeElement.blur();
      to.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
    });
    // the date opens once the drag is handled: wait for the day, the check says it when it never comes
    await page.waitForFunction((h) => location.hash === h, `#journee-${day}`, { timeout: 10000 }).catch(() => {});
    await settled(page);
    check((await here()).startsWith(`#journee-${day} `), `date tapée puis glisser : ${await here()}`);
    // Escape gives the day back; a date after the readings is never left above another day
    await goto(page, `journee-${other}`);
    await type(day);
    await page.keyboard.press('Escape');
    check((await page.locator('#day-pick').inputValue()) === other, `Échap : la date reste ${await page.locator('#day-pick').inputValue()}`);
    await type('2099-01-01');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
    await settled(page);
    check((await page.locator('#day-pick').inputValue()) === other && (await here()).startsWith(`#journee-${other} `), `date hors des relevés : ${await page.locator('#day-pick').inputValue()}, ${await here()}`);
  }
  await goto(page, `journee-${last}`);
  check((await page.locator('a[data-day-nav="next"]').count()) === 0, 'dernier jour : « Jour suivant » mène après les données');

  // 5. Entries: the signalled day (#725) and the calendar
  await goto(page, 'historique-jours');
  const unusual = await page.locator('#unusual-card tbody tr td:first-child a').first().getAttribute('href');
  if (unusual) {
    const day = unusual.replace('#historique-jours-', '');
    await goto(page, unusual.slice(1));
    check((await page.locator('#unusual-card .day-link').getAttribute('href')) === `#journee-${day}`, `jour signalé ${day} : pas de lien vers Ma journée`);
    check((await painted(page, '#unusual-card .day-link')) === 'peint', `jour signalé ${day} : lien non peint`);
  } else check(false, 'la démo n’a aucun jour inhabituel');
  await goto(page, 'historique-calendrier');
  check(/^#journee-\d{4}-\d{2}-\d{2}$/.test((await page.locator('#calendar-card .day-link').getAttribute('href')) ?? ''), 'calendrier : pas de lien vers Ma journée');

  // 6. The address opened directly; a date that does not exist is no page
  {
    const fresh = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const other = await fresh.newPage();
    other.on('console', (m) => m.type() === 'error' && errors.push(`console (lien direct) : ${m.text()}`));
    await openDemo(other, base, FIXTURE, `journee-${off}`);
    const direct = await rows(other);
    check(byName(direct, 'Appareil 2')?.kwh === 'non mesuré', `lien direct #journee-${off} : ${JSON.stringify(byName(direct, 'Appareil 2'))}`);
    await fresh.close();
  }
  await page.evaluate(() => (location.hash = '#journee-2026-02-31'));
  await ready(page);
  check((await page.locator('#day-split').count()) === 0, '#journee-2026-02-31 : une page pour un jour qui n’existe pas');

  // 7. 360 px, text 200 %, DejaVu Sans (A6): nothing sticks out of the window; the rows still painted
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await goto(page, `journee-${off}`);
  let out = ['?'];
  for (let i = 0; i < 20 && out.length; i++) {
    if (i) await frames(page);
    out = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth > 360 ? [`page ${document.documentElement.scrollWidth} px`] : [];
      // a table scrolls inside its own frame (.table-wrap): its cells are not « out »
      const els = [...document.querySelectorAll('#view *')].filter((el) => !el.closest('.table-wrap') || el.matches('.table-wrap'));
      return [
        ...wide,
        ...els
          .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > 360 + 0.5)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - 360)} px)`),
      ].slice(0, 4);
    });
  }
  check(!out.length, `360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
  const small = await rows();
  check(byName(small, 'Appareil 2')?.painted && byName(small, 'Reste non mesuré')?.painted, `360 px, 200 % : lignes non peintes (${JSON.stringify(small.filter((r) => !r.painted).map((r) => r.name))})`);
  for (const v of await seriousAxe(page)) errors.push(`Ma journée 360 px 200 % : axe ${v.id} → ${v.targets.join(' | ')}`);
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}

if (errors.length) {
  console.error(`Ma journée : ${errors.length} problème(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Ma journée : depuis « Une journée » et par son adresse, répartition peinte (lignes + reste = compteur), « non mesuré » jamais 0, courbe et ses valeurs, jour précédent / suivant, axe, 360 px à 200 % : OK');
