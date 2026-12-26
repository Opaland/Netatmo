// Direction D « L'encre et la chaleur » (proposal of 26/12/2026): builds the two static mock-ups
// accueil-d.html and systeme-d.html from direction-d/ (templates, style sheet, the two fonts
// subset to French), then renders them in Chromium. Each page is one file that requests nothing;
// the run fails on a request outside the file, a font that did not load or a page that scrolls
// sideways. Captures of the Accueil go to captures/ (390 px and 1 280 px, light).
//
// From the repository root, with the CI font (A15, A19):
//   FONTCONFIG_FILE=$PWD/web/e2e/polices-ci.conf node docs/design/maquettes/rendre-direction-d.mjs
// PW_CHROMIUM_PATH picks a Chromium (cloud container), as in web/e2e.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../../web/package.json', import.meta.url));
const { chromium } = require('playwright');
const src = (name) => new URL(`direction-d/${name}`, import.meta.url);
const b64 = (name) => readFileSync(src(name)).toString('base64');
const css = readFileSync(src('base.css'), 'utf8').replaceAll('{{FONT_B}}', b64('bricolage-fr.woff2')).replaceAll('{{FONT_A}}', b64('atkinson-fr.woff2'));
const f = (n) => n.toFixed(1);

/** The month as an object: one column a day, spent so far, the rest as expected. */
function strip() {
  const heat = [2.1, 2.4, 2.9, 2.6, 2.2, 2.5, 3.0, 2.3];
  const water = [0.7, 0.8, 0.6, 0.9, 0.7, 0.8, 0.7, 0.8];
  const [w, h, top, n] = [330, 120, 8, 30];
  const step = w / n;
  const bw = step - 3;
  const y = (v) => top + (h - top) * (1 - v / 6);
  const p = [
    `<svg class="bande" viewBox="0 0 ${w} ${h + 22}" role="img" aria-labelledby="bande-t" width="100%">`,
    '<title id="bande-t">Dépense de chaque jour de novembre : 26 € au 8, 27 € attendus à cette date, environ 126 € à la fin du mois.</title>',
    '<defs><pattern id="h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.5" height="5" fill="var(--trait)"/></pattern></defs>',
  ];
  for (let i = 0; i < n; i++) {
    const x = i * step + 1.5;
    if (i < 8) {
      const yh = y(heat[i]);
      const yw = y(heat[i] + water[i]);
      p.push(`<rect class="j" style="--i:${i}" x="${f(x)}" y="${f(yh)}" width="${f(bw)}" height="${f(h - yh)}" rx="2" fill="var(--chauffage)"/>`);
      p.push(`<rect class="j" style="--i:${i}" x="${f(x)}" y="${f(yw)}" width="${f(bw)}" height="${f(yh - yw - 1.5)}" rx="2" fill="var(--eau)"/>`);
    } else {
      const v = 3.6 + ((i - 8) * (5.4 - 3.6)) / 21;
      p.push(`<rect x="${f(x)}" y="${f(y(v))}" width="${f(bw)}" height="${f(h - y(v))}" rx="2" fill="url(#h)" stroke="var(--trait)" stroke-width="1"/>`);
    }
  }
  const ye = y(27 / 8);
  p.push(`<line x1="0" x2="${f(8 * step)}" y1="${f(ye)}" y2="${f(ye)}" stroke="var(--encre)" stroke-width="2" stroke-dasharray="5 4"/>`);
  p.push(`<line x1="0" x2="${w}" y1="${h}" y2="${h}" stroke="var(--trait-fort)"/>`);
  for (const d of [1, 8, 15, 22, 30]) p.push(`<text x="${f((d - 0.5) * step)}" y="${h + 16}" text-anchor="${d === 30 ? 'end' : 'middle'}">${d}</text>`);
  return `${p.join('')}</svg>`;
}

/** « Consommation et froid »: twelve months and the running one, drawn by hand (shape only). */
function chart() {
  const heat = [420, 900, 1020, 720, 640, 370, 130, 40, 20, 10, 30, 220, 110];
  const water = [60, 100, 110, 100, 100, 90, 80, 70, 70, 70, 70, 80, 40];
  const temp = [9, 4, 1, 3, 7, 12, 17, 21, 24, 23, 19, 13, 9];
  const labels = ['nov.', '', 'janv.', '', 'mars', '', 'mai', '', 'juil.', '', 'sept.', '', 'nov.'];
  const [w, h, left, top] = [330, 150, 40, 10];
  const n = heat.length;
  const step = (w - left - 30) / n;
  const y = (v) => top + (h - top) * (1 - v / 1200);
  const yt = (t) => top + (h - top) * (1 - t / 24);
  const p = [
    `<svg viewBox="0 0 ${w} ${h + 24}" role="img" aria-labelledby="cf-t" width="100%">`,
    '<title id="cf-t">Consommation de chaque mois depuis novembre 2025, chauffage et eau chaude, avec la température extérieure : plus il fait froid, plus le chauffage consomme.</title>',
  ];
  for (const v of [0, 600, 1200]) {
    p.push(`<line x1="${left}" x2="${w - 30}" y1="${f(y(v))}" y2="${f(y(v))}" stroke="var(--trait)"/>`);
    p.push(`<text x="${left - 6}" y="${f(y(v) + 4)}" text-anchor="end">${v < 1000 ? v : '1 200'}</text>`);
  }
  for (const t of [0, 12, 24]) p.push(`<text x="${w - 26}" y="${f(yt(t) + 4)}">${t}°</text>`);
  for (let i = 0; i < n; i++) {
    const x = left + i * step + 2;
    const bw = step - 4;
    const yh = y(heat[i]);
    const yw = y(heat[i] + water[i]);
    if (i === n - 1) p.push(`<rect x="${f(x)}" y="${f(yw)}" width="${f(bw)}" height="${f(h - yw)}" rx="2" fill="url(#h)" stroke="var(--trait-fort)"/>`);
    else {
      p.push(`<rect x="${f(x)}" y="${f(yh)}" width="${f(bw)}" height="${f(h - yh)}" rx="2" fill="var(--chauffage)"/>`);
      p.push(`<rect x="${f(x)}" y="${f(yw)}" width="${f(bw)}" height="${f(Math.max(2, yh - yw - 1.5))}" rx="2" fill="var(--eau)"/>`);
    }
    if (labels[i]) p.push(`<text x="${f(x + bw / 2)}" y="${h + 16}" text-anchor="middle">${labels[i]}</text>`);
  }
  const pts = temp.map((t, i) => `${f(left + i * step + step / 2)},${f(yt(t))}`).join(' ');
  p.push(`<polyline points="${pts}" fill="none" stroke="var(--encre)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>`);
  return `${p.join('')}</svg>`;
}

const ICONS = {
  accueil: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z"/>',
  pieces: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  historique: '<path d="M4 19h16M5 15l4-5 4 3 6-8"/>',
  usages: '<path d="M13 3 6 13h5l-1 8 7-10h-5z"/>',
  outils: '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3L15 12l-3-3z"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
const CHEVRON = '<svg class="chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>';
const THEME_JS = "<script>document.querySelector('.theme').addEventListener('click',()=>{const r=document.documentElement;const d=r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;r.dataset.theme=d?'light':'dark'})</script>";

const pages = ['accueil-d', 'systeme-d'];
for (const name of pages) {
  let html = readFileSync(src(`${name}.html`), 'utf8');
  for (const [k, v] of Object.entries({ CSS: css, STRIP: strip(), CHART: chart(), CHEVRON, THEME_JS })) html = html.replaceAll(`{{${k}}}`, v);
  for (const k of Object.keys(ICONS)) html = html.replaceAll(`{{I:${k}}}`, icon(k));
  if (html.includes('{{')) throw new Error(`${name}: a placeholder is left`);
  writeFileSync(new URL(`${name}.html`, import.meta.url), html);
}

const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
let failed = false;
for (const name of pages) {
  const page = new URL(`${name}.html`, import.meta.url);
  for (const width of [390, 1280]) {
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: scheme, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const tab = await ctx.newPage();
      const outside = [];
      await tab.route('**/*', (route) => {
        const url = route.request().url();
        if (url === page.href) return route.continue();
        outside.push(url.slice(0, 60));
        return route.abort();
      });
      await tab.goto(page.href);
      await tab.evaluate(() => document.fonts.ready);
      const r = await tab.evaluate(() => ({
        fonts: [...document.fonts].filter((x) => x.status === 'loaded').length,
        wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        height: document.documentElement.scrollHeight,
      }));
      const label = `${name} ${width} ${scheme === 'light' ? 'clair' : 'sombre'}`;
      console.log(`${label} : ${r.height} px de haut, ${r.fonts} polices chargées, ${outside.length} requête(s) hors du fichier, débordement ${r.wide} px`);
      if (r.fonts < 3 || r.wide > 0 || outside.length) failed = true;
      if (name === 'accueil-d' && scheme === 'light') await tab.screenshot({ path: fileURLToPath(new URL(`captures/accueil-d-${width}.png`, import.meta.url)), fullPage: true });
      await ctx.close();
    }
  }
}
await browser.close();
if (failed) process.exit(1);
