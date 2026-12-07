// v3.1 #702 (D105 b): the « Électroménager » usage, the Meross plugs added up with the detail by
// appliance (Compteur → Électroménager), on the fixture « prises-meross » (collector/fixtures.py:
// three made-up plugs written by the collector's own path, a gap of three days, a plug without any
// day). Checked:
// - the plain demo (no `has_meross`) shows nothing of it and never asks for meross.enc.json;
// - the fixture: the Compteur row says the total and « incomplet »; the page sums the days
//   measured only (a missing day is neither 0 nor a mean), names each plug that misses days and
//   the plug without any; « Autres usages en détail » lists the plugs once, marked Meross;
// - a name typed in ⚙ Sources de données is kept on the device, shown, and sent nowhere;
// - axe clean, no horizontal scroll at 360 px with text at 200 %;
// - #721, « Électroménager commenté » on the fixture « electromenager-commente » (Meross alone, a washing
//   machine, a dryer and a fridge, the note of the last month written by the collector's own path): the
//   card, its tag « rédigée par l'IA », « Les chiffres font foi », what a day of operation is, and the
//   computed figures under the appliances' names are PAINTED at 360 px with text at 200 %; axe clean;
//   without the meta's flag (« prises-meross ») nothing of it and electromenager.enc.json never asked.
// Run after `npm run build`: node e2e/electromenager.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'prises-meross';
const NOTE_FIXTURE = 'electromenager-commente'; // #721
for (const name of [FIXTURE, NOTE_FIXTURE])
  if (!existsSync(join(WEB, 'dist/demo-fixtures', name, 'meta.enc.json'))) {
    execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), name], { cwd: join(WEB, '..'), stdio: 'inherit' });
  }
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

try {
  // 1. The plain demo: no Meross plug, nothing shown, nothing fetched
  await openDemo(page, base);
  await goto(page, 'compteur');
  check((await page.locator('a[href="#compteur-electromenager"]').count()) === 0, 'démo : la ligne « Électroménager » est affichée sans prise Meross');
  await goto(page, 'compteur-autres');
  check(!/Meross|Électroménager/.test(await text()), 'démo : « Autres usages en détail » parle de Meross sans prise Meross');
  await goto(page, 'parametres-sources');
  check((await page.locator('#devices-meross').count()) === 0, 'démo : ⚙ Sources montre une section Meross');
  check(asked.length === 0, `démo : meross.enc.json demandé sans le drapeau has_meross (${asked.length})`);

  // 2. The fixture: the Compteur row, then the page, over 12 months
  await openDemo(page, base, FIXTURE);
  await goto(page, 'compteur');
  await period('12m');
  const row = await text('a[href="#compteur-electromenager"]');
  check(row.includes(`${kwhText(SUM_1 + SUM_2)} sur la période, incomplet · 3 appareils`), `Compteur : ligne « Électroménager » « ${row} »`);
  await goto(page, 'compteur-electromenager');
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
  await goto(page, 'compteur-autres');
  const parts = await text('#bd-parts');
  check((parts.match(/prise Meross/g) ?? []).length === 2, `Autres usages : les deux prises Meross mesurées, une fois chacune (${parts})`);

  // 3. A name typed in ⚙ Sources is kept on this device, used, and never sent
  await goto(page, 'parametres-sources');
  const input = page.locator('#devices-meross input[data-shelly-name="m1"]');
  check((await input.count()) === 1, '⚙ Sources : pas de champ pour nommer la prise m1');
  await input.fill(NAME);
  await input.dispatchEvent('change');
  await goto(page, 'compteur-electromenager');
  check((await text('#appl-card')).includes(NAME), '⚙ Sources : le nom saisi n’est pas repris dans Électroménager');
  check(leaked.length === 0, `le nom saisi est parti sur le réseau : ${leaked.join(', ')}`);

  // 4. 360 px, text at 200 % (as e2e/sweep.mjs sets it): nothing sticks out of the window, on the
  // page and in ⚙ Sources (a card clips what overflows it: the page's own width says nothing)
  await page.setViewportSize({ width: 360, height: 800 });
  // the widest font, DejaVu Sans (the CI's), as e2e/sweep.mjs (A6)
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  for (const route of ['compteur-electromenager', 'parametres-sources']) {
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
  await goto(page, 'compteur-electromenager');
  check((await page.locator('#appl-note').count()) === 1, `${NOTE_FIXTURE} : carte « Électroménager commenté » absente`);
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
  check(/^Lave-linge : \d+ jours de fonctionnement/m.test(figures), `${NOTE_FIXTURE} : ligne du lave-linge (${figures})`);
  check(/^Sèche-linge : \d+ jours? de fonctionnement, .*2,6 kWh par jour de fonctionnement/m.test(figures), `${NOTE_FIXTURE} : ligne du sèche-linge (${figures})`);
  check(/^Réfrigérateur : [\d,]+ kWh par jour sur les 30 derniers jours, .*\(\+\d+ %\) : (dérive|hausse par temps plus chaud)/m.test(figures), `${NOTE_FIXTURE} : ligne du réfrigérateur (${figures})`);
  check(!/prise \d/.test(await text('#appl-note .md')), `${NOTE_FIXTURE} : un pseudonyme reste dans le texte, au lieu du nom`);
  check(askedNote.length === 1, `${NOTE_FIXTURE} : electromenager.enc.json demandé ${askedNote.length} fois (attendu 1)`);
  for (const v of await seriousAxe(page)) errors.push(`${NOTE_FIXTURE} : axe ${v.id} → ${v.targets.join(' | ')}`);
  const out = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(out <= 0, `${NOTE_FIXTURE} à 360 px, texte 200 % : la page défile en largeur de ${out} px`);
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
