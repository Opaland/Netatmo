// v2.4 #570: the screens face the gaps of a real account, in shape (fixture « trous-reels »,
// collector/fixtures.py: the water heater without any reading from Sept. 2023 to Jan. 2025, every
// room lost 41 days then 5 days while Linky counted them, a radiator added in Oct. 2025, a room
// stopped on purpose since July 2025). A missing measure is never drawn nor counted as 0, a total
// that holds missing days says « incomplet », and no comparison makes a rise of a gap.
// Run after `npm run build`: node e2e/trous.mjs   (port E2E_PORT; the fixture is made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { frames, goto, openDemo, ready, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = 'trous-reels';
for (const f of [FIXTURE, 'trou-41-jours'])
  if (!existsSync(join(WEB, 'dist/demo-fixtures', f, 'meta.enc.json')))
    execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', join(WEB, 'dist/demo-fixtures'), f], { cwd: join(WEB, '..'), stdio: 'inherit' });
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4197));
const browser = await (process.env.E2E_BROWSER === 'webkit' ? webkit : chromium).launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
const text = (css = '#view') => page.locator(css).first().innerText();
const pick = async (css, value) => {
  await page.selectOption(css, value);
  await frames(page);
  await ready(page);
};
/** #736: the secondary filters of Historique (year, usage, detail) are folded under « Filtres ». */
const openFilters = async () => {
  const s = page.locator('#view details.filters-more:not([open]) > summary');
  if (await s.count()) await s.click();
};
const openValues = () => page.evaluate(() => document.querySelectorAll('#view details').forEach((d) => (d.open = true)));

try {
  await openDemo(page, base, FIXTURE);

  // Année par année: the water heater of 2024 is « non mesuré », the change of 2025 leaves it out
  await goto(page, 'historique-annees');
  const row = (y) =>
    page.evaluate((y) => {
      const tr = [...document.querySelectorAll('#years-card table')[0].querySelectorAll('tbody tr')].find((r) => r.cells[0].textContent.trim().startsWith(String(y)));
      return tr ? [...tr.cells].map((c) => c.textContent.trim()) : [];
    }, y);
  const y24 = await row(2024);
  check(y24[3]?.trim() === 'non mesuré', `Année par année : chauffe-eau 2024 « ${y24[3]} », attendu « non mesuré »`);
  check(/incomplet/.test(y24[1]), `Année par année : total 2024 sans « incomplet » (${y24[1]})`);
  const y25 = await row(2025);
  check(!/\+4\d\s?%/.test(y25.at(-1)), `Année par année : évolution 2025 « ${y25.at(-1)} » (la hausse d'un chauffe-eau non mesuré)`);
  const years = await text('#years-card');
  check(/Évolution de 2025\s: hors Bureau \(ajouté le 20 oct\. 2025\) et Chauffe-eau \(sans relevé sur l’une des périodes comparées\)/.test(years), 'Année par année : 2025 ne nomme pas ce qui est laissé hors de l’évolution (ajouté, sans relevé)');
  // #580: one count of missing days for 2024 (45, the change's), the water heater named, not counted 366 days
  check(/Total de 2024 incomplet\s: sans le chauffe-eau \(non mesuré\), et 45 jours manquants pour le chauffage/.test(years), `Année par année : le total 2024 ne dit pas ce qu’il compte (${years.match(/Total de 2024[^\n]*/)?.[0]})`);
  // #1027: the 45 days lost in 2024 leave both years, and it is said
  check(/Évolution de 2025\s: [^\n]*comparaison sur les 3\d\d jours relevés les deux années/.test(years), `Année par année : les jours comparés de 2025 ne sont pas dits (${years.match(/Évolution de 2025[^\n]*/)?.[0]})`);
  check(!/366 jours manquants/.test(years), 'Année par année : « 366 jours manquants » pour une année dont le chauffe-eau est déjà « non mesuré »');

  // Rapport annuel 2025 and 2024
  await goto(page, 'rapport');
  await pick('select[data-set="reportYear"]', '2025');
  const r25 = await text();
  check(!/\+4\d\s?% vs 2024/.test(r25), 'Rapport 2025 : hausse « vs 2024 » d’un chauffe-eau non mesuré');
  check(/Chauffe-eau\t1\s?\d{3}\tnon mesuré\t—/.test(r25), 'Rapport 2025 : la ligne Chauffe-eau ne dit pas « non mesuré » pour 2024');
  check(!/\t0\t—|\t0\t−100\s?%/.test(r25), 'Rapport 2025 : une pièce à 0 kWh pour une année sans relevé');
  await pick('select[data-set="reportYear"]', '2024');
  const r24 = await text();
  check(/chauffe-eau non mesuré en 2024/.test(r24), 'Rapport 2024 : « 100 % / 0 % » au lieu de « chauffe-eau non mesuré »');
  check(!/−100\s?%/.test(r24), 'Rapport 2024 : −100 % pour le chauffe-eau non mesuré');

  // Accueil, every period: the water heater (no reading in 2024) and the radiator added in 2025 are
  // left out of both sides of the verdict and named; the reference years stay, so the verdict does
  await goto(page, 'accueil');
  for (const [period, label] of [
    ['month', 'Mois'],
    ['12m', '12 mois'],
    ['year', 'Année'],
  ]) {
    await page.locator(`[data-set="home"][data-value="${period}"]`).click();
    await frames(page);
    await ready(page);
    const home = await page.evaluate(() => document.querySelector('.verdict')?.textContent ?? '');
    check(/que d'habitude|Comme d'habitude/.test(home), `Accueil (${label}) : plus de verdict (« ${home.slice(0, 120)} »)`);
    // the water heater is named either way: « sans relevé » here, or « hors ligne » when its gap
    // touches the year before (#346, comparableRecords)
    check(/hors Bureau \(ajouté le 20 oct\. 2025\)/.test(home) && /Chauffe-eau/.test(home), `Accueil (${label}) : le verdict ne nomme pas le Bureau ajouté et le chauffe-eau (« ${home.replace(/\s+/g, ' ').slice(0, 300)} »)`);
  }
  await page.locator('[data-set="home"][data-value="month"]').click();
  await frames(page);
  await ready(page);

  // Historique, every month: no 0 for the water heater of 2024, « incomplet » by a month with gaps
  await goto(page, 'historique');
  await page.locator('[data-set="period"][data-value="all"]').click();
  await frames(page);
  await ready(page);
  await openValues();
  const table = await text('#main-table');
  const line = (label) => table.split('\n').find((l) => l.startsWith(label)) ?? '';
  check(/^juin 2024\t[\d\s]+\tnon mesuré\t/.test(line('juin 2024')), `Historique : eau chaude de juin 2024 « ${line('juin 2024')} », attendu « non mesuré »`);
  check(/\t[1-9][\d\s]* incomplet/.test(line('août 2023')), `Historique : août 2023 (8 jours perdus) sans total « incomplet » : ${line('août 2023')}`);
  check(/^sept\. 2023(\tnon mesuré){3}$/.test(line('sept. 2023').trim()), `Historique : septembre 2023 (aucun relevé) n'est pas « non mesuré » : ${line('sept. 2023')}`);
  check(!/incomplet/.test(line('juin 2023')), `Historique : juin 2023 (complet) marqué « incomplet »`);

  // Hiver contre hiver: the days missing of each winter are said under the change
  const winter = await text('.season-tiles + p');
  check(/comparaison sur les \d+ jours relevés les deux hivers/.test(winter), `Hiver contre hiver : les manques de 2024–2025 ne sont pas dits (${winter})`);
  // #580: the note follows a sentence ended by a period: it starts with a capital
  check(/\. Hors Bureau \(ajouté le 20 oct\. 2025\)/.test(winter), `Hiver contre hiver : la note ne commence pas par une majuscule (${winter})`);

  // Expliquer janvier 2025: no « Eau chaude » part, the water heater's run said with its own end
  await goto(page, 'outils-expliquer');
  await pick('select[data-explain-month]', '2025-01');
  const ex = await text();
  check(!/^Eau chaude\t/m.test(ex), 'Expliquer janvier 2025 : une part « Eau chaude » pour un chauffe-eau sans relevé en janvier 2024');
  check(/Chauffe-eau\s: hors ligne du 4 oct\. 2023 au 11 janv\. 2025/.test(ex), 'Expliquer janvier 2025 : le chauffe-eau n’est pas dit avec la fin de son trou');
  check(!/Salon\s: hors ligne/.test(ex), 'Expliquer janvier 2025 : un trou de novembre 2024 (entre les deux mois) est cité');

  // Historique by room: the kitchen switched off on purpose (June 2025) uses 0, it is no missing measure
  await goto(page, 'historique');
  await openFilters();
  await pick('select[data-set="period"]', '2025');
  await page.locator('[data-set="split"][data-value="room"]').click();
  await frames(page);
  await ready(page);
  await openValues();
  const head = (await text('#main-table thead')).split('\t').map((s) => s.trim());
  const dec = (await text('#main-table')).split('\n').find((l) => l.startsWith('déc. 2025'))?.split('\t') ?? [];
  const kitchen = dec[head.indexOf('Cuisine')]?.trim();
  check(kitchen === '0', `Historique par pièce : Cuisine (arrêtée) en décembre 2025 « ${kitchen} », attendu 0`);
  await page.locator('[data-set="split"][data-value="category"]').click();
  await frames(page);
  await ready(page);

  // Questions types, « Ce mois est-il normal ? » for March 2026: the reference years exist
  await goto(page, 'outils-questions');
  await pick('#question-month', '2026-03');
  await page.locator('[data-question="normal"]').click();
  await frames(page);
  await ready(page);
  const q = await text();
  check(!/ni le même mois une année précédente/.test(q), 'Questions : « ni le même mois une année précédente » alors que mars 2025 existe');
  check(/Hors Bureau \(ajouté le 20 oct\. 2025\)/.test(q), 'Questions : le Bureau ajouté n’est pas nommé');

  // Pièce Chauffe-eau, sur l'année: the days missing a year earlier are said by the amounts
  await goto(page, 'piece-r-ce');
  await page.getByRole('radio', { name: 'Année' }).first().click();
  await frames(page);
  await ready(page);
  const ce = await text('#piece-conso');
  check(/2025\s: \d+ jours manquants/.test(ce), `Pièce Chauffe-eau : les jours manquants de 2025 ne sont pas dits (${ce.split('\n').slice(0, 4).join(' / ')})`);

  // #1000, #1001: 41 days lost by every room are no saving, in either view, and the screen says how many
  const gap = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await openDemo(gap, base, 'trou-41-jours', 'accueil');
  for (const period of ['month', 'season', '12m', 'year']) {
    await gap.locator(`[data-set="home"][data-value="${period}"]`).click();
    await frames(gap);
    await ready(gap);
    const t = await gap.locator('.verdict').innerText();
    const p = Number(/\(([−+]?)\s?(\d+)\s?%\)/.exec(t)?.[2] ?? NaN);
    check(p < 10, `trou-41-jours, ${period} : ${p} % d’écart, la panne passe pour une économie`);
    check(/\d+ jours sans relevé\s: l’attendu ne compte que les jours relevés/.test(t), `trou-41-jours, ${period} : les jours sans relevé ne sont pas dits`);
    check(/Pourquoi\s\?/.test(t) === (period === 'month'), `trou-41-jours, ${period} : « Pourquoi ? » n’explique qu’un mois`);
  }
  // however long the state label of the day is (« 1er janv. · à renouveler »), it stays in the header of a 360 px phone
  await gap.setViewportSize({ width: 360, height: 800 });
  await gap.evaluate(() => (document.querySelector('.tag-state .tag-long').textContent = 'Données du 29 févr. · à renouveler, à renouveler'));
  await frames(gap);
  const over = await gap.evaluate(() => {
    const head = document.querySelector('header.top').getBoundingClientRect();
    return Math.max(...[...document.querySelectorAll('.top-actions > *')].map((e) => e.getBoundingClientRect().right - head.right));
  });
  check(over <= 0.5, `En-tête à 360 px : ${Math.round(over)} px de trop avec un long libellé d’état`);
  await gap.close();
} catch (err) {
  errors.push(`trous : ${err.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`${errors.length} problème(s) :\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Trous réels (#570) : OK');
