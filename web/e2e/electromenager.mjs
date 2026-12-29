// v3.1 #702 (D105 b): the « Électroménager » usage, the Meross plugs added up with the detail by
// appliance (Usages → Électroménager), on the fixture « prises-meross » (collector/fixtures.py:
// three made-up plugs written by the collector's own path, a gap of three days, a plug without any
// day). Checked:
// - #703: the published demo has made-up Meross plugs too (collector/demo.py `_meross`, written by
//   the collection itself: « Sèche-linge » 90 days, « Lave-vaisselle » the same days but a week the
//   cloud reported at 0 Wh, « Cave à vin » without history): on what is painted, each plug's line
//   and how many days it was measured, the week said missing and never counted 0, the plug without
//   any day named;
// - « shelly-seul » (the demo without Meross, no `has_meross`) shows nothing of it and never asks
//   for meross.enc.json;
// - the fixture: the Usages row says the total and « incomplet »; the page sums the days
//   measured only (a missing day is neither 0 nor a mean), names each plug that misses days and
//   the plug without any; « Autres usages en détail » lists the plugs once, marked Meross;
// - a name typed in ⚙ Sources de données is kept on the device, shown, and sent nowhere;
// - axe clean, no horizontal scroll at 360 px with text at 200 %;
// - #721, « Électroménager commenté » on the fixture « electromenager-commente » (Meross alone, a washing
//   machine, a dryer and a fridge, the note of the last month written by the collector's own path): the
//   card, its tag « rédigée par l'IA », « Les chiffres font foi », what a day of operation is, and the
//   computed figures under the appliances' names are PAINTED at 360 px with text at 200 %; axe clean;
//   without the meta's flag (« prises-meross ») nothing of it and electromenager.enc.json never asked.
// - #1200, « Quand lancer une machine »: see step 6.
// Run after `npm run build`: node e2e/electromenager.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'prises-meross';
const WITHOUT = 'shelly-seul'; // the demo without its Meross plugs (collector/fixtures.py)
const NOTE_FIXTURE = 'electromenager-commente'; // #721
for (const f of [FIXTURE, WITHOUT, NOTE_FIXTURE]) {
  if (!existsSync(join(WEB, 'dist/demo-fixtures', f, 'meta.enc.json'))) {
    execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), f], { cwd: join(WEB, '..'), stdio: 'inherit' });
  }
}
// #703: the demo's made-up plugs (collector/demo.py MEROSS_PLUGS, MEROSS_DAYS, MEROSS_GAP)
const DEMO_DAYS = 90;
const DEMO_GAP = 7;
// The fixture's made-up values (collector/fixtures.py prises_meross), the day n days ago:
// « Appareil 1 » 900 + 40 × (n mod 5) Wh, « Appareil 2 » 400 + 150 × (n mod 3) Wh except n = 10, 11, 12.
// Summed as the app does (kWh per day, oldest day first), so that the rounding is the same.
const sumKwh = (wh) => Array.from({ length: 60 }, (_, i) => 60 - i).reduce((s, n) => (wh(n) === null ? s : s + wh(n) / 1000), 0);
const SUM_1 = sumKwh((n) => 900 + 40 * (n % 5));
const SUM_2 = sumKwh((n) => (n >= 10 && n <= 12 ? null : 400 + 150 * (n % 3)));
const kwhText = (kwh) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: Math.abs(kwh) < 100 ? 1 : 0 }).format(kwh)} kWh`;
const NAME = 'Appareil renommé ici'; // typed in ⚙ Sources: must never leave the device

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4199));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
const asked = [];
const askedNote = [];
const leaked = [];
page.on('request', (r) => {
  if (r.url().includes('meross.enc.json')) asked.push(r.url());
  if (r.url().includes('electromenager.enc.json')) askedNote.push(r.url());
  if (`${r.url()} ${r.postData() ?? ''}`.includes(NAME) || decodeURIComponent(r.url()).includes(NAME)) leaked.push(r.url());
});
const text = (css = '#view') => page.locator(css).first().innerText();
const period = async (value) => {
  await page.click(`[data-set=meter][data-value="${value}"]`);
  await frames(page);
  await ready(page);
};
/**
 * The rows of the « Électroménager par appareil » list as painted: title, subtitle, value, and
 * whether the title is the element painted at its centre once scrolled into view (A28: never
 * innerText alone). Polled until the list is there.
 */
async function partsPainted() {
  for (let i = 0; i < 40; i++) {
    const rows = await page.evaluate(() => {
      const ul = document.querySelector('#appl-card ul.list');
      if (!ul) return null;
      return [...ul.querySelectorAll(':scope > li')].map((li) => {
        const t = li.querySelector('.t');
        t.scrollIntoView({ block: 'center' });
        const r = t.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const s = (css) => li.querySelector(css)?.textContent.trim() ?? '';
        return { title: s('.t'), sub: s('.s'), value: s('.v'), painted: r.width > 0 && !!hit && t.contains(hit) };
      });
    });
    if (rows) return rows;
    await frames(page);
  }
  return [];
}
/** The text of `css` if it is painted (its first line's centre hits it), else null. */
const paintedText = (css) =>
  page.evaluate((css) => {
    const el = document.querySelector(css);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getClientRects()[0];
    const hit = r && document.elementFromPoint(r.x + Math.min(r.width / 2, 40), r.y + r.height / 2);
    return hit && el.contains(hit) ? el.textContent.replace(/\s+/g, ' ').trim() : null;
  }, css);

try {
  // 0. #703: the published demo, its made-up Meross plugs over 12 months (the 90 days inside)
  {
    await openDemo(page, base);
    await goto(page, 'usages');
    await period('12m');
    const demoRow = await paintedText('a[href="#usages-electromenager"]');
    check(/kWh sur la période, incomplet · 3 appareils/.test(demoRow ?? ''), `démo : ligne « Électroménager » d’Usages non peinte ou fausse (« ${demoRow} »)`);
    await goto(page, 'usages-electromenager');
    const rows = await partsPainted();
    const row = (name) => rows.find((r) => r.title === name);
    for (const name of ['Sèche-linge', 'Lave-vaisselle']) check(row(name)?.painted, `démo : « ${name} » absente ou recouverte (${JSON.stringify(rows)})`);
    const days = Number(/sur (\d+)$/.exec(row('Sèche-linge')?.sub ?? '')?.[1]);
    check(days >= 365, `démo : période de 12 mois attendue (« ${row('Sèche-linge')?.sub} »)`);
    check(row('Sèche-linge')?.sub === `mesuré ${DEMO_DAYS} jours sur ${days}`, `démo : Sèche-linge « ${row('Sèche-linge')?.sub} », attendu ${DEMO_DAYS} jours mesurés`);
    // the week the cloud reported at 0 Wh is absent: never a measured day at 0
    check(row('Lave-vaisselle')?.sub === `mesuré ${DEMO_DAYS - DEMO_GAP} jours sur ${days}`, `démo : Lave-vaisselle « ${row('Lave-vaisselle')?.sub} », attendu ${DEMO_DAYS - DEMO_GAP} jours mesurés (la semaine perdue jamais comptée 0)`);
    check(!row('Cave à vin'), 'démo : « Cave à vin », sans aucun relevé, a une ligne d’énergie');
    const demoTotal = await paintedText('#appl-total');
    check(/total incomplet/.test(demoTotal ?? ''), `démo : total sans « incomplet », ou non peint (${demoTotal})`);
    const missing = (name) => Number(new RegExp(`(\\d+) jours manquants pour ${name}`).exec(demoTotal ?? '')?.[1]);
    check(missing('Lave-vaisselle') === days - DEMO_DAYS + DEMO_GAP, `démo : jours manquants de Lave-vaisselle non dits ou faux (${demoTotal})`);
    check(missing('Lave-vaisselle') - missing('Sèche-linge') === DEMO_GAP, `démo : la semaine perdue n’est pas dite (${demoTotal})`);
    check(/aucun relevé pour Cave à vin/.test(demoTotal ?? ''), `démo : la prise sans historique n’est pas nommée (${demoTotal})`);
    for (const v of await seriousAxe(page)) errors.push(`démo, Électroménager : axe ${v.id} → ${v.targets.join(' | ')}`);
    check(asked.length > 0, 'démo : meross.enc.json jamais demandé alors que la démo a des prises Meross');
  }

  // 1. The demo without Meross (« shelly-seul »): nothing shown, nothing fetched
  asked.length = 0;
  await openDemo(page, base, WITHOUT);
  await goto(page, 'usages');
  check((await page.locator('a[href="#usages-electromenager"]').count()) === 0, `${WITHOUT} : la ligne « Électroménager » est affichée sans prise Meross`);
  await goto(page, 'usages-autres');
  check(!/Meross|Électroménager/.test(await text()), `${WITHOUT} : « Autres usages en détail » parle de Meross sans prise Meross`);
  await goto(page, 'parametres-sources');
  check((await page.locator('#devices-meross').count()) === 0, `${WITHOUT} : ⚙ Sources montre une section Meross`);
  check(asked.length === 0, `${WITHOUT} : meross.enc.json demandé sans le drapeau has_meross (${asked.length})`);

  // 2. The fixture: the Usages row, then the page, over 12 months
  await openDemo(page, base, FIXTURE);
  await goto(page, 'usages');
  await period('12m');
  const row = await text('a[href="#usages-electromenager"]');
  check(row.includes(`${kwhText(SUM_1 + SUM_2)} sur la période, incomplet · 3 appareils`), `Usages : ligne « Électroménager » « ${row} »`);
  await goto(page, 'usages-electromenager');
  const card = await text('#appl-card');
  check(card.includes(kwhText(SUM_1 + SUM_2)), `Électroménager : total attendu ${kwhText(SUM_1 + SUM_2)} (jours mesurés seulement), lu « ${card.slice(0, 200)} »`);
  const total = await text('#appl-total');
  check(/total incomplet/.test(total), `Électroménager : total sans « incomplet » (${total})`);
  check(/aucun relevé pour Appareil 3/.test(total), `Électroménager : la prise sans aucun jour n’est pas nommée (${total})`);
  check(/\d+ jours manquants pour Appareil 2/.test(total), `Électroménager : les jours manquants d’Appareil 2 ne sont pas dits (${total})`);
  await page.evaluate(() => document.querySelectorAll('#view details[data-values]').forEach((d) => (d.open = true)));
  const values = await text('#appl-card table');
  const line = (name) => values.split('\n').find((l) => l.startsWith(name))?.split('\t').map((s) => s.trim()) ?? [];
  check(/^60 \/ \d+$/.test(line('Appareil 1')[1] ?? ''), `Électroménager : Appareil 1 « ${line('Appareil 1')[1]} » jours mesurés, attendu 60`);
  check(/^57 \/ \d+$/.test(line('Appareil 2')[1] ?? ''), `Électroménager : Appareil 2 « ${line('Appareil 2')[1]} » jours mesurés, attendu 57 (trois jours hors ligne, jamais 0)`);
  check(line('Appareil 2')[2] === kwhText(SUM_2), `Électroménager : Appareil 2 « ${line('Appareil 2')[2]} », attendu ${kwhText(SUM_2)} (sans les jours manquants)`);
  for (const v of await seriousAxe(page)) errors.push(`Électroménager : axe ${v.id} → ${v.targets.join(' | ')}`);
  // #721: no note without the meta's flag
  check((await page.locator('#appl-note, #appl-note-zone').count()) === 0, `${FIXTURE} : « Électroménager commenté » montré sans le drapeau has_appliance_note`);
  check(askedNote.length === 0, `${FIXTURE} : electromenager.enc.json demandé sans le drapeau (${askedNote.length})`);
  await goto(page, 'usages-autres');
  const parts = await text('#bd-parts');
  check((parts.match(/prise Meross/g) ?? []).length === 2, `Autres usages : les deux prises Meross mesurées, une fois chacune (${parts})`);

  // 3. A name typed in ⚙ Sources is kept on this device, used, and never sent
  await goto(page, 'parametres-sources');
  const input = page.locator('#devices-meross input[data-shelly-name="m1"]');
  check((await input.count()) === 1, '⚙ Sources : pas de champ pour nommer la prise m1');
  await input.fill(NAME);
  await input.dispatchEvent('change');
  await goto(page, 'usages-electromenager');
  check((await text('#appl-card')).includes(NAME), '⚙ Sources : le nom saisi n’est pas repris dans Électroménager');
  check(leaked.length === 0, `le nom saisi est parti sur le réseau : ${leaked.join(', ')}`);

  // 4. 360 px, text at 200 % (as e2e/sweep.mjs sets it): nothing sticks out of the window, on the
  // page and in ⚙ Sources (a card clips what overflows it: the page's own width says nothing)
  await page.setViewportSize({ width: 360, height: 800 });
  // the widest font, DejaVu Sans (the CI's), as e2e/sweep.mjs (A6)
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  for (const route of ['usages-electromenager', 'parametres-sources']) {
    await goto(page, route);
    const out = await page.evaluate(() =>
      [...document.querySelectorAll('#view *')]
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        // a values table scrolls in its own box (.table-wrap): that is not the page sticking out
        .filter((el) => {
          for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false;
          return true;
        })
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    );
    check(!out.length, `${route} à 360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
  }

  // 5. #721: « Électroménager commenté », at 360 px with text at 200 % in DejaVu Sans (the worst case, A6)
  await openDemo(page, base, NOTE_FIXTURE);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await goto(page, 'usages-electromenager');
  check((await page.locator('#appl-note').count()) === 1, `${NOTE_FIXTURE} : carte « Électroménager commenté » absente`);
  // v3.1 review: « Autres usages en détail » gives a Meross plug the same kWh as this page, its
  // days without reading not estimated, and says « incomplet » (#702 criterion 3)
  const usage = await text('#appl-card');
  const here = usage.match(/Lave-linge\nmesuré [^\n]*\n([\d,]+)\skWh/)?.[1];
  await goto(page, 'usages-autres');
  const others = await text('#bd-parts');
  const there = others.match(/Lave-linge\n[^\n]*incomplet\n([\d,]+)\skWh/)?.[1];
  const n = (t) => Math.round(Number(t?.replace(',', '.'))); // the card rounds to the kWh
  check(!!here && !!there && n(here) === n(there), `${NOTE_FIXTURE} : lave-linge ${here} kWh dans « Électroménager », ${there} kWh (incomplet) dans « Autres usages » (${others.slice(0, 300)})`);
  await goto(page, 'usages-electromenager');
  // what is painted, not what is in the DOM (A28): each part scrolled into view, the element at the
  // centre of its first line box inside the window is the part itself (or inside it)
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
  for (const [css, what] of [
    ['#appl-note-title', 'le titre'],
    ['#appl-note .tag', 'l’étiquette « rédigée par l’IA »'],
    ['#appl-note .md', 'le texte'],
    ['#appl-note .appl-note-figures li', 'la première ligne des chiffres'],
    ['#appl-note .appl-note-figures li:last-child', 'la ligne du froid'],
    ['#appl-note .day-note-trust', '« Les chiffres font foi »'],
  ])
    check(await painted(css), `${NOTE_FIXTURE} : ${what} de la carte n’est pas peint à 360 px, texte 200 %`);
  const note = await text('#appl-note');
  check(/rédigée par l.IA/.test(note) && /Les chiffres font foi/.test(note), `${NOTE_FIXTURE} : étiquette ou « Les chiffres font foi » absents (${note.slice(0, 200)})`);
  check(/jour de fonctionnement/.test(note) && /un relevé par jour/.test(note), `${NOTE_FIXTURE} : ce qu’est un jour de fonctionnement n’est pas dit`);
  const figures = await text('#appl-note .appl-note-figures');
  check(/^Lave-linge\s: \d+ jours de fonctionnement/m.test(figures), `${NOTE_FIXTURE} : ligne du lave-linge (${figures})`);
  check(/^Sèche-linge\s: \d+ jours? de fonctionnement, .*2,6\skWh par jour de fonctionnement/m.test(figures), `${NOTE_FIXTURE} : ligne du sèche-linge (${figures})`);
  check(/^Réfrigérateur\s: [\d,]+\skWh par jour sur les 30 derniers jours, .*\(\+\d+\s%\)\s: (dérive au-delà de \+\d+\s%, avec au plus [\d,]+\s°C de plus dehors|hausse avec plus de [\d,]+\s°C de plus dehors)/m.test(figures), `${NOTE_FIXTURE} : ligne du réfrigérateur (${figures})`);
  check(!/prise \d/.test(await text('#appl-note .md')), `${NOTE_FIXTURE} : un pseudonyme reste dans le texte, au lieu du nom`);
  check(askedNote.length === 1, `${NOTE_FIXTURE} : electromenager.enc.json demandé ${askedNote.length} fois (attendu 1)`);
  // v3.1 review: the « sent to the AI » block open. It scrolls (max-height, style.css .facts-json):
  // axe refuses a scroll area the keyboard cannot reach, which a closed <details> hid from it.
  await page.locator('#appl-note details > summary').click();
  const sent = await page.locator('#appl-note pre').evaluate((p) => ({ scrolls: p.scrollHeight > p.clientHeight, painted: p.getClientRects().length > 0 }));
  check(sent.painted && sent.scrolls, `${NOTE_FIXTURE} : le bloc envoyé à l'IA n'est pas un cadre qui défile (${JSON.stringify(sent)})`);
  for (const v of await seriousAxe(page)) errors.push(`${NOTE_FIXTURE} : axe ${v.id} → ${v.targets.join(' | ')}`);
  const out = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(out <= 0, `${NOTE_FIXTURE} à 360 px, texte 200 % : la page défile en largeur de ${out} px`);

  // 6. #1200: « Quand lancer une machine » on the demo (off-peak hours read: 22 h → 6 h), on a phone set
  // to another time zone, the clock held by the test: painted, exact to the minute, redrawn alone when
  // the range starts, the gain of a day in euros with its assumption; nothing once the contract is Base
  {
    const phone = await browser.newContext({ viewport: { width: 360, height: 800 }, timezoneId: 'America/New_York' });
    const p = await phone.newPage();
    p.on('console', (m) => m.type() === 'error' && errors.push(`machine, console : ${m.text()}`));
    p.on('pageerror', (e) => errors.push(`machine : ${e.message}`));
    await p.clock.install({ time: new Date('2026-12-29T20:50:00Z') }); // 21 h 50 in Paris
    await openDemo(p, base);
    await p.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    await goto(p, 'usages-electromenager');
    await p.locator('#machine-now').waitFor();
    const flat = async (css) => (await p.locator(css).innerText()).replace(/\s+/g, ' ');
    const before = await flat('#machine-now');
    check(before === 'Heures pleines maintenant Prochaines heures creuses à 22 h.', `machine : à 21 h 50, « ${before} »`);
    const body = await flat('#machine-card');
    check(/Sèche-linge 2,\d kWh par jour d’utilisation \(\d+ jours\) ≈ 0,\d\d €/.test(body), `machine : gain du sèche-linge absent (« ${body} »)`);
    check(/Hypothèse : toute l’énergie du jour/.test(body) && /à l’heure de Paris/.test(body), `machine : hypothèse ou heure de Paris non dites (« ${body} »)`);
    const seen = await p.locator('#machine-now .verdict-title').evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    check(seen, 'machine : l’état du moment n’est pas peint à 360 px, texte 200 %');
    const wide = await p.evaluate(() => [...document.querySelectorAll('#machine-card *')].filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5).length);
    check(wide === 0, `machine : ${wide} élément(s) dépassent à 360 px, texte 200 %`);
    for (const v of await seriousAxe(p)) errors.push(`machine : axe ${v.id} → ${v.targets.join(' | ')}`);
    await p.clock.fastForward('10:05');
    const after = await flat('#machine-now');
    check(/^Heures creuses maintenant, jusqu’à 6 h /.test(after), `machine : à 22 h, la carte restée ouverte dit « ${after} »`);
    await goto(p, 'parametres-contrat');
    await p.locator('select[data-field="offer"]').last().selectOption('edf-trv-base');
    await goto(p, 'usages-electromenager');
    check((await p.locator('#appl-card .meter-total').count()) === 1 && (await p.locator('#machine-card').count()) === 0, 'machine : carte montrée avec un contrat Base');
    await phone.close();
  }
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Électroménager : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Électroménager : OK');
