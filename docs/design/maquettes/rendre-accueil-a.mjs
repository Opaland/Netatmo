// #730 (D113): renders the static mock-up accueil-a.html in Chromium and measures its text
// contrast. Four full-page captures (390 px and 1 280 px, light and dark) go to captures/; every
// painted text is checked at 4.5:1 against the surface under it; any request other than the file
// itself (and its data: font) fails the run, as does a heading font that did not load.
// #860: the surface is read from background-color only. A text over a background-image (a
// gradient, hatching) or under an opacity below 1 would be measured against the wrong surface:
// it is counted « non mesuré », named, and fails the run instead.
//
// From the repository root, with the CI font (A15, A19):
//   FONTCONFIG_FILE=$PWD/web/e2e/polices-ci.conf node docs/design/maquettes/rendre-accueil-a.mjs
// PW_CHROMIUM_PATH picks a Chromium (cloud container), as in web/e2e.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Playwright lives in web/node_modules: resolve it from there, not from this folder.
const require = createRequire(new URL('../../../web/package.json', import.meta.url));
const { chromium } = require('playwright');

// The mock-up and its heading font: accueil-a by default; « accueil-d-givre "Barlow Semi Condensed" » for
// the direction D proposal (docs/design/direction-d-givre-et-braise.md).
const [MOCKUP = 'accueil-a', FONT = 'Atkinson Hyperlegible Next'] = process.argv.slice(2);
const page = new URL(`${MOCKUP}.html`, import.meta.url);
const out = (name) => fileURLToPath(new URL(`captures/${name}`, import.meta.url));
const MIN = 4.5;

const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
let failed = false;
for (const width of [390, 1280]) {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: scheme, deviceScaleFactor: 1 });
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
    const report = await tab.evaluate(([min, font]) => {
      const rgba = (s) => {
        const m = s.match(/rgba?\(([^)]+)\)/);
        if (!m) return null;
        const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
      };
      const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3])).concat(1);
      // Why the colour under el cannot be read from background-color alone, or null: an image
      // painted under the text (up to the first opaque layer), or an opacity anywhere above it.
      const unmeasurable = (el) => {
        let opaque = false;
        for (let e = el; e; e = e.parentElement) {
          const st = getComputedStyle(e);
          if (Number(st.opacity) < 1) return `opacity ${st.opacity}`;
          if (!opaque && st.backgroundImage !== 'none') return 'background-image';
          const c = rgba(st.backgroundColor);
          if (c && c[3] === 1) opaque = true;
        }
        return null;
      };
      const surface = (el) => {
        const layers = [];
        for (let e = el; e; e = e.parentElement) {
          const c = rgba(getComputedStyle(e).backgroundColor);
          if (c && c[3] > 0) {
            layers.push(c);
            if (c[3] === 1) break;
          }
        }
        let bg = [255, 255, 255, 1];
        for (const c of layers.reverse()) bg = over(c, bg);
        return bg;
      };
      const lum = (c) => {
        const [r, g, b] = c.slice(0, 3).map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a, b) => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      const rows = [];
      const unmeasured = [];
      for (const el of document.querySelectorAll('body *')) {
        const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
        if (!own) continue;
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height || getComputedStyle(el).visibility !== 'visible') continue;
        const why = unmeasurable(el);
        if (why) {
          unmeasured.push({ text: own.slice(0, 40), why });
          continue;
        }
        const bg = surface(el);
        const fg = over(rgba(getComputedStyle(el).color), bg);
        rows.push({ text: own.slice(0, 40), ratio: Math.round(ratio(fg, bg) * 100) / 100 });
      }
      rows.sort((a, b) => a.ratio - b.ratio);
      const h1 = getComputedStyle(document.querySelector('h1')).fontFamily;
      return {
        count: rows.length,
        lowest: rows.slice(0, 3),
        below: rows.filter((r) => r.ratio < min),
        unmeasured,
        font: document.fonts.check(`600 16px "${font}"`) && [...document.fonts].some((f) => f.family.includes(font) && f.status === 'loaded'),
        h1,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    }, [MIN, FONT]);
    const name = `${MOCKUP}-${width}-${scheme === 'light' ? 'clair' : 'sombre'}.png`;
    // A full-page capture keeps the viewport: the sticky tab bar would be painted mid-page. The
    // viewport takes the height of the page instead, so the bar sits at its end, as on a phone.
    const height = await tab.evaluate(() => document.documentElement.scrollHeight);
    await tab.setViewportSize({ width, height });
    await tab.screenshot({ path: out(name), fullPage: true });
    const low = report.lowest.map((r) => `${r.ratio}:1 « ${r.text} »`).join(' ; ');
    console.log(`${name} : ${report.count} textes, ${report.unmeasured.length} non mesurés, contraste le plus bas ${low} ; police de titres chargée : ${report.font ? 'oui' : 'NON'} ; débordement ${report.overflow} px ; requêtes hors du fichier : ${outside.length}`);
    for (const r of report.below) console.log(`  sous ${MIN}:1 : ${r.ratio}:1 « ${r.text} »`);
    for (const r of report.unmeasured) console.log(`  non mesuré (${r.why}) : « ${r.text} »`);
    if (report.below.length || report.unmeasured.length || !report.font || report.overflow > 0 || outside.length) failed = true;
    await ctx.close();
  }
}
await browser.close();
if (failed) {
  console.error('ÉCHEC : contraste, texte non mesuré, police, débordement ou requête (voir ci-dessus).');
  process.exit(1);
}
