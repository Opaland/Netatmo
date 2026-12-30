// Compare ("Comparer"): years side by side, annual totals and the EDF offer comparator.
import { daysBetween } from '../periods';
import {
  type Category,
  CATEGORY_LABEL,
  type DayRecord,
  MONTHS_SHORT,
  SEASON_MONTHS,
  addDays,
  seasonOf,
  cumulativeByYear,
  minusYears,
  monthlyBySeason,
  monthlyByYear,
  pctChange,
  total,
} from '../aggregate';
import { atColdOf, climateMonthly, djuBetween } from '../analysis';
import { djuMethodText, yearCold } from '../dju';
import { woodYear } from '../isolation';
import { type State, ds, setState, state } from '../app';
import { type Series, barChart, chartCaption, cssVar, lineChart } from '../charts';
import { SEASON_DEFINITION, dayLong, dayShort, monthLong, monthShort, plural, seasonLabel, signedPct } from '../glossary';
import { yearLine, yearsLine } from '../history';
import { countedWhat } from '../home';
import { term } from '../plain';
import { routeKey } from '../router';
import { uncertainDays } from '../checks';
import { cutDays } from './quality';
import { WITH_SUBSCRIPTION } from '../synthese';
import { INCOMPLETE, bucketMarks, countIn, coveredYear, incompleteText, monthKeys, shortDate, uncertainText, yoyCaveat, yoyWindow } from '../periods';
import { comparedYears, offlineInfo } from './offline-rooms';
import { incompleteParts } from '../room-offline';
import {
  avgPrice,
  contracts,
  costAvailable,
  costOf,
  esc,
  firstDay,
  fmtEur,
  fmtKwh,
  lastDay,
  longDate,
  nf0,
  UNMEASURED,
  UNMEASURED_CELL,
  pct,
  seasonStyle,
  table,
  tableToggle,
  yearColor,
} from '../ui';
import { html } from '../trusted';
import { alertHtml, legend, tile } from '../components';
import { countedHtml } from './counted';
import { comparison } from './offer-comparison';
import { NO_BASE_TEXT, comparedOffers } from '../analysis';
import { MIN_OFFER_DAYS, noOffersText } from '../ev';
import { periodAt } from '../offers';
import { lazyCard } from '../lazy';
import { tenant, tenantNote } from '../tenant';
import { verdictWood, woodOver } from './wood-state';
import { woodSpread } from '../wood';

/**
 * #553: what the « Hiver contre hiver » card compares. A select, like « Période » in the card next
 * to it: as a segment, the three long choices took three lines (142 px) at 360 px with 100 % text,
 * while the design system keeps the segment's line wrap for 200 % text; the select shows the same
 * three choices on one line (44 px). Left aside (written in the PR): shorter labels (they say what
 * is compared with what), each choice wrapped inside its button (three or four lines at 360 px).
 */
const COMPARE_MODES: [State['compareMode'], string][] = [
  ['season', 'Hiver / hiver précédent'],
  ['monthly', "Cette année / l'an dernier"],
  ['cumul', 'Toutes les années'],
];

/**
 * #337: « Pourquoi ce mois ? » — each of the last 12 months that has the same month a year
 * earlier opens « Expliquer un mois » on it (#outils-expliquer-AAAA-MM).
 */
export function explainLinks(records: DayRecord[], last: string): string {
  const have = new Set(records.map((r) => r.day.slice(0, 7)));
  const months: string[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)) - 1 - i, 1));
    const ym = d.toISOString().slice(0, 7);
    if (have.has(ym) && have.has(`${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`)) months.push(ym);
  }
  if (!months.length) return '';
  // #386: folded, one line on the screen (twelve links took five lines at 360 px)
  return `<details class="table-details" id="explain-fold"><summary>Pourquoi un mois a changé ?</summary><p class="hint explain-links" id="explain-links">${months
    .map((m) => `<a class="link" href="#${routeKey({ page: 'outil', tool: 'expliquer', month: m })}"><span class="sr-only">Expliquer </span>${esc(monthShort(m))}<span class="sr-only"> (${esc(monthLong(m))})</span></a>`)
    .join(' · ')}</p></details>`;
}

/**
 * #308 / #386: « history » (Historique: winter against winter, this year against last year, all
 * the years), « years » (Historique → Année par année: the totals of each calendar year),
 * « offers » (Outils → Quelle offre ?) or « ev » (Outils → Une voiture électrique).
 */
export function renderCompare(view: HTMLElement, records: DayRecord[], part: 'history' | 'years' | 'offers' | 'ev' = 'history') {
  if (part === 'offers') {
    view.innerHTML = html('<div id="grid-zone"></div>' + (comparatorCard() || `<section class="card"><p class="hint muted">${noComparison()}</p></section>`));
    drawComparator();
    if (document.getElementById('market-zone')) void lazyCard(() => import('./market-offer'), (m) => m.mountMarketOffer(document.getElementById('market-zone')), { zone: 'market-zone', what: 'Une offre de marché' });
    // D140: the new regulated tariff (what it costs, how it is computed), opened from the Accueil
    void lazyCard(() => import('./budget'), (m) => m.fillOffers(), { zone: 'grid-zone', what: 'Nouveau tarif' });
    return;
  }
  if (part === 'ev') {
    if (tenant().on) {
      view.innerHTML = html(tenantNote('La simulation de recharge est masquée'));
      return;
    }
    view.innerHTML = html(ds!.offers.size && ds!.tempo.rows.length ? '' : '<section class="card"><p class="hint muted">Simulation disponible avec les tarifs réglementés et les jours Tempo (prochaine collecte).</p></section>');
    // S-2.14: electric-vehicle charging simulator, lazy module
    void lazyCard(() => import('./ev'), (m) => m.mountEv(view), { zone: view, what: 'Voiture électrique' });
    return;
  }
  const years = ds!.meta.years;
  const last = lastDay();
  const lastYear = Number(last.slice(0, 4));
  // #297: first day of these records (a room or a first year can start late), lost or estimated days
  const first = records.reduce((a, r) => (r.day < a ? r.day : a), records[0]?.day ?? firstDay());
  const uncertain = uncertainDays(records, ds!.estimated, first, last);
  const mode = state.compareMode;
  if (part === 'years') {
    view.innerHTML = html(yearsCard(records, first, last, uncertain));
    return;
  }

  // #298: seasons (Sept → Aug) keyed by the year they start, the current one included
  const curSeason = Number(seasonOf(last).slice(0, 4));
  const bySeason = monthlyBySeason(records);
  const seasons = [...new Set([...bySeason.keys()].map((k) => Number(k.slice(0, 4))))].filter((y) => y <= curSeason).sort();
  // maquette « Historique »: the two last complete winters and the one running
  const pickedSeasons = (state.compareSeasons ?? seasons.filter((y) => y >= curSeason - 2)).filter((y) => seasons.includes(y));
  // « Cette année / l'an dernier »: two years; « Toutes les années »: the year chips
  const selected = mode === 'monthly' ? years.filter((y) => y >= lastYear - 1) : state.compareYears.filter((y) => years.includes(y)).sort();

  const climateOk = !!ds!.weather;
  const corrected = state.climate && climateOk && mode !== 'cumul';
  const title = mode === 'season' ? 'Hiver contre hiver' : mode === 'monthly' ? "Cette année contre l'an dernier" : 'Toutes les années';
  const sub =
    mode === 'season'
      ? 'kWh par mois'
      : mode === 'monthly'
        ? 'kWh par mois'
        : 'kWh cumulés depuis le 1er janvier';
  // #299: the period of the card, under its title (one card, one period)
  const shownSeasons = pickedSeasons.length ? pickedSeasons : [curSeason];
  const period =
    mode === 'season'
      ? `${shownSeasons.length > 1 ? `hivers ${seasonLabel(Math.min(...shownSeasons))} à ` : 'hiver '}${seasonLabel(Math.max(...shownSeasons))} (sept. – août${Math.max(...shownSeasons) === curSeason ? `, au ${dayShort(last)}` : ''})`
      : mode === 'monthly'
        ? `${lastYear - 1} et ${yearLine(lastYear, last)}`
        : yearsLine(Math.min(...(selected.length ? selected : [lastYear])), last);
  view.innerHTML = html`
  <section class="card" id="cmp-card">
    <div class="card-head"><h2>${title} <small class="muted">${sub}</small></h2><span class="card-period">${esc(period)}</span></div>
    <label class="select"><span class="sr-only">Comparer</span><select data-set="compareMode">${COMPARE_MODES.map(([v, l]) => `<option value="${v}"${mode === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    ${
      climateOk && mode !== 'cumul'
        ? `<label class="switch"><span><b>À climat égal</b><br><small class="muted">corrige l'écart de froid entre les ${mode === 'season' ? 'hivers' : 'années'}</small></span><input type="checkbox" role="switch" data-toggle="climate" aria-label="À climat égal"${state.climate ? ' checked' : ''}></label>${state.climate ? '' : `<p class="hint muted">Comparer à ${term('climat')}, c'est retirer l'effet de la météo.</p>`}`
        : ''
    }
    ${mode === 'season' ? seasonTiles(records, pickedSeasons, curSeason, !!corrected) : ''}
    <div class="chart tall" id="cmp-chart" role="img" aria-label="${
      mode === 'season' ? 'Hivers, kWh par mois de septembre à août' : mode === 'cumul' ? 'Années, kWh cumulés depuis le 1er janvier' : 'Cette année et l’an dernier, kWh par mois'
    }"></div>
    <div id="cmp-legend"></div>
    ${
      mode === 'monthly'
        ? ''
        : `<details class="table-details" id="cmp-choose"${chipsOpen ? ' open' : ''}><summary>${mode === 'season' ? 'Choisir les hivers' : 'Choisir les années'}</summary>${
      mode === 'season'
        ? `<div class="chips" role="group" aria-label="Hivers affichés">${seasons
            .map(
              (y) =>
                `<button type="button" class="chip" data-season="${y}" aria-pressed="${pickedSeasons.includes(y)}"><span class="swatch" style="background:${seasonStyle(y, curSeason).color}"></span>${seasonLabel(y)}${y === curSeason ? ' <small>en cours</small>' : ''}</button>`,
            )
            .join('')}</div>`
        : mode === 'cumul'
          ? `<div class="chips" role="group" aria-label="Années">${years
              .map(
                (y) =>
                  `<button type="button" class="chip" data-year="${y}" aria-pressed="${selected.includes(y)}"><span class="swatch" style="background:${yearColor(y)}"></span>${y}</button>`,
              )
              .join('')}</div>`
          : ''
    }</details>`
    }
    <div id="cmp-table"></div>
    ${explainLinks(records, last)}
    ${countedHtml()}
    <details class="table-details"><summary>Comment c’est calculé</summary><p class="hint muted">${
      mode === 'season'
        ? `Saison de chauffe : ${SEASON_DEFINITION}, pour comparer des hivers entiers. L'hiver en cours (pointillé) s'arrête au ${longDate(last)}.`
        : mode === 'cumul'
          ? `Total cumulé depuis le 1er janvier. L'année en cours s'arrête au ${longDate(last)}. Une courbe interrompue signale des jours estimés ou perdus (le cumul reprend ensuite).`
          : "Consommation de chaque mois. Les barres hachurées sont des mois incomplets (mois en cours, début de la collecte) ou avec des jours estimés ou perdus : le détail est dans l'infobulle."
    }${
      corrected
        ? " <strong>À climat égal</strong> : le chauffage de chaque mois est ramené aux <span class=\"term\">degrés-jours</span> d'un mois moyen (le chauffe-eau n'est pas corrigé). Les jours sans relevé d'un appareil y sont estimés d'après ses autres jours du mois ; à moins de sept jours relevés, rien n'est estimé."
        : ''
    }</p></details>
  </section>`;

  const el = document.getElementById('cmp-chart')!;
  let ser: Series[] = [];
  let labels: string[] = [];
  // #297: partial months (first data month, current month) and months with estimated or lost days
  const marksOf = (keys: string[]) => bucketMarks(keys, 'month', first, last, uncertain);
  if (mode === 'monthly') {
    const m = corrected ? climateMonthly(records, ds!.weather!, last, offlineInfo().lost) : monthlyByYear(records);
    labels = MONTHS_SHORT;
    ser = selected.map((y) => {
      const marks = marksOf(monthKeys(y));
      const raw = m.get(y) ?? [];
      return {
        name: String(y),
        color: y === lastYear ? cssVar('--year-0') : cssVar('--year-1'),
        data: raw.map((v) => (v === null ? null : Math.round(v))),
        raw,
        notes: marks.map((k) => k.note),
        marks: marks.map((k) => k.partial || k.uncertain > 0),
      };
    });
    barChart(el, { labels, series: ser, stacked: false, price: avgPrice() });
  } else if (mode === 'cumul') {
    // #297: estimated or lost days break the line (the total goes on after them)
    const c = cumulativeByYear(records, last, uncertain);
    labels = Array.from({ length: 366 }, (_, i) => {
      const d = new Date(Date.UTC(2024, 0, 1 + i)); // leap year: 366 labels, 29 Feb repeats 28 Feb in other years (#245)
      return `${d.getUTCDate() === 1 ? '1er' : d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
    });
    ser = selected.map((y) => ({
      name: String(y),
      color: yearColor(y),
      data: (c.get(y) ?? []).map((v) => (v === null ? null : Math.round(v))),
      measure: 'last' as const,
      width: y === lastYear ? 3 : 2,
    }));
    lineChart(el, { labels, series: ser, price: avgPrice(), emphasize: String(lastYear) });
  } else {
    let s = bySeason;
    if (corrected) {
      // re-key the corrected calendar months into Sept → Aug seasons
      const cm = climateMonthly(records, ds!.weather!, last, offlineInfo().lost);
      s = new Map();
      for (const [y, months] of cm) {
        months.forEach((v, m) => {
          if (v === null) return;
          const key = m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
          if (!s.has(key)) s.set(key, new Array(12).fill(null));
          s.get(key)![SEASON_MONTHS.indexOf(m)] = v;
        });
      }
    }
    labels = SEASON_MONTHS.map((m) => MONTHS_SHORT[m]);
    ser = pickedSeasons
      .filter((y) => s.has(`${y}-${y + 1}`))
      .map((y) => {
        const k = `${y}-${y + 1}`;
        const marks = marksOf(SEASON_MONTHS.map((m) => `${m >= 8 ? y : y + 1}-${String(m + 1).padStart(2, '0')}`));
        const st = seasonStyle(y, curSeason);
        const raw = s.get(k)!;
        return {
          name: `${seasonLabel(y)}${y === curSeason ? ' (en cours)' : ''}`,
          color: st.color,
          dashed: st.dashed,
          width: st.width,
          data: raw.map((v) => (v === null ? null : Math.round(v))),
          raw,
          lastLabel: y === curSeason ? shortDate(last) : undefined,
          notes: marks.map((m) => m.note),
        };
      });
    lineChart(el, { labels, series: ser, price: avgPrice(), endLabels: false, legend: false });
  }
  // #304: the legend as HTML under the chart, readable at 200 % (dashed: the season running)
  if (mode === 'season') {
    document.getElementById('cmp-legend')!.innerHTML = html(
      legend(ser.map((x) => ({ label: x.dashed ? `${x.name.replace(' (en cours)', '')} en cours (au ${shortDate(last)})` : `Hiver ${x.name}`, color: x.color, kind: x.dashed ? 'line' : 'swatch' }))),
    );
  }
  const step = mode === 'cumul' ? 7 : 1;
  document.getElementById('cmp-table')!.innerHTML = html(tableToggle(
    table(
      [mode === 'cumul' ? 'Jour' : 'Mois', ...ser.map((s) => s.name)],
      labels.filter((_, i) => i % step === 0).map((l, j) => [esc(l), ...ser.map((s) => s.data[j * step] ?? '—')]),
    ),
  ));
}

/**
 * #386: « Année par année » (Historique → Année par année), the totals of each calendar year.
 * The caveats of a change (estimated days, a shorter window) are a list under the table, not
 * notes cut in a scrolled cell; the cold of each year is in degree-days, a term explained on touch.
 */
function yearsCard(records: DayRecord[], first: string, last: string, uncertain: Set<string>): string {
  const years = ds!.meta.years;
  const lastYear = Number(last.slice(0, 4));
  const firstYear = Number(first.slice(0, 4));
  const caveats: string[] = [];
  // #570: a usage measured somewhere in the archive but not in a year writes « non mesuré », never 0;
  // #580: the days missing of the total are those of the usages measured that year (incompleteParts)
  const cats: Category[] = ['heating', 'water_heater'];
  // Year-over-year: the same window in both years (to date, and from the first data day
  // when the previous year started late), with its caveats (#297).
  const rows = years
    .slice()
    .reverse()
    .map((y) => {
      const full = total(records, `${y}-01-01`, `${y}-12-31`);
      const win = yoyWindow(y, first, last);
      const heat = total(
        records.filter((r) => r.cat === 'heating'),
        `${y}-01-01`,
        `${y}-12-31`,
      );
      const isCurrent = y === lastYear;
      // #570: a room without any reading on one side (the water heater all of 2024) is left out of
      // the change and named, never a rise or a fall of the whole
      const both = win ? comparedYears(records, win.from, win.to) : null;
      const d = win && both ? pctChange(total(both.records, win.from, win.to), total(both.records, win.prevFrom, win.prevTo)) : null;
      // « à date » is said once under the table; what is left weakens the change of this year
      const doubt = both?.names.length ? uncertainDays(both.records, ds!.estimated, first, last) : uncertain;
      const parts = yoyCaveat(win, both?.cut.size ? new Set([...doubt].filter((d) => !both.cut.has(d))) : doubt, { cuts: cutDays() }).split(' · ').filter((c) => c && c !== 'à date');
      if (both?.days) parts.push(both.days); // #1027: the days without a reading are out of both years
      if (both?.phrase) parts.unshift(both.phrase);
      const caveat = parts.length > 0;
      if (caveat && (d !== null || both?.days)) caveats.push(`Évolution de ${y} : ${parts.map((c) => c.replace(/^(\d{4}) : /, '$1 compte ')).join(', ')}`);
      const end = isCurrent ? last : `${y}-12-31`;
      const inc = incompleteParts(records, `${y}-01-01`, end, cats);
      const lost = inc.days > 0 || inc.unmeasured.length > 0;
      const low = (c: Category) => CATEGORY_LABEL[c].toLowerCase();
      if (lost) caveats.push(`Total de ${y} ${INCOMPLETE} : ${incompleteText(inc.unmeasured.map(low), inc.days, cats.filter((c) => !inc.unmeasured.includes(c)).map(low), UNMEASURED)}`);
      const usage = (c: Category, kwh: number) => (inc.unmeasured.includes(c) ? UNMEASURED_CELL : kwh);
      const since = y === firstYear && first > `${y}-01-01` ? ` <small class="muted">depuis le ${shortDate(first)}</small>` : '';
      // #464: the cold of the year from the first day of data, « au moins » when days are missing
      const from = coveredYear(y, first, last).covFrom;
      // #1004: its subscription too (a year of it for twelve days of data: 347 € here, 76 € in the report)
      const cost = costOf(records, from, end, true);
      const heatRecs = records.filter((r) => r.cat === 'heating');
      const heatDays = new Set(heatRecs.map((r) => r.day));
      const w = ds!.weather ? yearCold(ds!.weather, y, from, end, (has) => total(heatRecs.filter((r) => has(r.day)), from, end), (d) => heatDays.has(d)) : null;
      if (w?.caveat) caveats.push(w.caveat);
      return [
        `<span class="swatch" style="background:${yearColor(y)}"></span>${y}${isCurrent ? ` <small class="muted">en cours, au ${shortDate(last)}</small>` : since}`,
        lost ? `${nf0.format(Math.round(full))} <small class="muted">${INCOMPLETE} *</small>` : full,
        usage('heating', heat),
        usage('water_heater', full - heat),
        ...(costAvailable() ? [cost === null ? '—' : fmtEur(cost)] : []), // #1221: a year without a price keeps its cell
        ...(w ? [w.cell, w.perDju] : []),
        d === null ? '—' : `${pct(d)}${caveat ? ' *' : ''}`,
      ];
    });

  const withCold = !!ds!.weather;
  return `<section class="card" id="years-card">
    <div class="card-head"><h2>Totaux par année <small class="muted">kWh</small></h2><span class="card-period">${esc(yearsLine(Math.min(...years), last))}</span></div>
    ${table(
      [
        'Année',
        'Total kWh',
        'Chauffage',
        'Chauffe-eau',
        ...(costAvailable() ? [`Coût (${WITH_SUBSCRIPTION})`] : []),
        ...(withCold ? ['Froid de l’année (degrés-jours)', 'Chauffage par degré-jour (kWh)'] : []),
        'Évolution',
      ],
      rows,
      1,
      { stack: true },
    )}
    ${woodYears(records, first, last)}
    ${caveats.length ? `<p class="hint muted">* À lire avec prudence :</p><ul class="hint muted caveats">${caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    ${
      withCold
        ? `<p class="hint muted">Le froid de chaque année se compte en ${term('dju')} : plus il y en a, plus il a fait froid. Calcul : ${esc(djuMethodText(ds!.meta.weather_source))}. Le chauffage par degré-jour compare le chauffage d’une année à l’autre sans l’effet de la météo : s’il baisse, le logement chauffe mieux.</p>`
        : ''
    }
    <p class="hint muted">L'évolution de l'année en cours compare la même période des deux années : du 1er janvier au ${dayLong(last, false)}. Quand l'année précédente a commencé en cours d'année (début de la collecte), l'évolution porte sur la même période des deux années.</p>
    ${countedHtml()}
  </section>`;
}

/**
 * #460: with the stove's wood (verdictWood: the one split of #433), the heating of each year
 * electricity + wood, in kWh, per degree-day and in euros (hors abonnement): the electricity alone
 * made the home look better insulated than it is. Empty without a stove and wood bought.
 */
function woodYears(records: DayRecord[], first: string, last: string): string {
  const daily = verdictWood(state.cat, state.rooms);
  if (!daily) return '';
  const heat = records.filter((r) => r.cat === 'heating');
  const priced = costAvailable();
  const rows = ds!.meta.years
    .slice()
    .reverse()
    .map((y) => {
      const end = y === Number(last.slice(0, 4)) ? last : `${y}-12-31`;
      // #464: the span and the cold of the table above (from the first day of data, « au moins »)
      const from = coveredYear(y, first, last).covFrom;
      const w = woodYear(heat, daily, ds!.weather ?? null, y, from, end);
      const cost = priced ? costOf(heat, `${y}-01-01`, end) : null;
      return [
        String(y),
        Math.round(w.kwh),
        Math.round(w.wood),
        ...(ds!.weather ? [w.cold?.perDju ?? '—'] : []),
        ...(priced ? [cost === null ? '—' : fmtEur(cost + w.woodEur)] : []),
      ];
    });
  return `<h3 class="money-h" id="years-wood-title">Chauffage électricité + bois</h3>
    ${table(['Année', 'Chauffage (kWh)', 'dont bois', ...(ds!.weather ? ['Par degré-jour (kWh)'] : []), ...(priced ? ['Coût (hors abonnement)'] : [])], rows)}
    <p class="hint muted">Le bois du poêle, ${woodSpread()} (comme le verdict de l’Accueil) ; le coût ajoute le prix payé pour le bois au chauffage électrique. <a class="link" href="#parametres-logement">Bois et hypothèses</a></p>`;
}

/** The winter / year chips stay unfolded once used (a chip redraws the card). */
let chipsOpen = false;

/**
 * Maquette « Historique »: the two last complete winters side by side and their change. At
 * equal climate, the older winter is shown as it would have been with the cold of the newer one
 * (its heating × degree-days ratio; the water heater is not corrected), so that the tiles and the
 * sentence give the same change; the raw kWh are written under it.
 */
/**
 * #366: winter against winter with the wood of the stove: the whole heating (electricity + wood)
 * in energy and in euros, so that heat moved to the stove does not read as a saving.
 */
function woodSeasons2(records: DayRecord[], a: number, b: number, cut: Set<string>): string {
  const span = (y: number) => [`${y}-09-01`, `${y + 1}-08-31`] as const;
  // #1005: no wood of the days before the electricity is known (withWood's rule)
  const start = records.reduce((m, r) => (!m || r.day < m ? r.day : m), '');
  const woodOf = ([f, t]: readonly [string, string]) => woodOver(start > f ? start : f, t, cut); // the days compared, as the electricity
  const wa = woodOf(span(a));
  const wb = woodOf(span(b));
  if (!wa || !wb || (wa.kwh < 1 && wb.kwh < 1)) return '';
  const heat = records.filter((r) => r.cat === 'heating');
  const side = (y: number, w: { kwh: number; eur: number }) => {
    const kwh = total(heat, ...span(y));
    const eur = costOf(heat, ...span(y));
    return { kwh: kwh + w.kwh, wood: w.kwh, eur: eur === null ? null : eur + w.eur };
  };
  const A = side(a, wa);
  const B = side(b, wb);
  const pe = pctChange(A.kwh, B.kwh);
  const pm = A.eur !== null && B.eur !== null ? pctChange(A.eur, B.eur) : null;
  const one = (y: number, x: typeof A) =>
    `${seasonLabel(y)} : ≈ ${fmtKwh(x.kwh)}${x.wood >= 1 ? ` dont ${fmtKwh(x.wood)} de bois` : ''}${x.eur !== null ? `, ≈ ${fmtEur(x.eur)}` : ''}`;
  // #426: folded under its headline (the change, electricity + wood), the winters inside: the tab
  // holds in 4 screens at 360 px. The figure that keeps the stove from reading as a saving stays
  // on the screen; only the detail per winter waits for a touch.
  const head = pe !== null ? `Électricité + bois : ${signedPct(pe)} en énergie${pm !== null ? `, ${signedPct(pm)} en euros` : ''}` : 'Chauffage électricité + bois';
  return `<details class="table-details" id="wood-seasons"><summary>${esc(head)}</summary><p><b>Chauffage électricité + bois</b> (hors abonnement) : ${esc(one(a, A))} ; ${esc(one(b, B))}.${
    pe !== null ? ` <b>${signedPct(pe)} en énergie${pm !== null ? `, ${signedPct(pm)} en euros` : ''}</b> vs l'hiver ${esc(seasonLabel(b))}, météo non corrigée.` : ''
  } <a class="link" href="#parametres-logement">Bois et hypothèses</a></p></details>`;
}

function seasonTiles(records: DayRecord[], picked: number[], current: number, climate: boolean): string {
  const done = picked.filter((y) => y < current).slice(-2);
  if (done.length < 2) return '';
  const [b, a] = done;
  const span = (y: number) => [`${y}-09-01`, `${y + 1}-08-31`] as const;
  // #570: a room without any reading in one of the two winters is left out of both and named, and
  // the days estimated or missing of each winter are said under the change
  const both = comparedYears(records, ...span(a), a - b);
  records = both.records;
  // #1027: the days without a reading leave both winters, their cold too
  const { weather } = both;
  const doubt = new Set([...uncertainDays(records, ds!.estimated, span(b)[0], span(a)[1])].filter((d) => !both.cut.has(d)));
  const notes = [
    both.phrase,
    both.days.replace('les deux années', 'les deux hivers'),
    ...[a, b].map((y) => countIn(doubt, ...span(y))).flatMap((n, i) => (n ? [`${seasonLabel(i ? b : a)} : ${uncertainText(n)}`] : [])),
  ].filter(Boolean);
  // #580: the note follows a sentence ended by a period (the change, the colder winter): a capital
  const said = notes.join(' · ');
  const note = said ? ` <small class="muted">${esc(`${said[0].toUpperCase()}${said.slice(1)}`)}</small>` : '';
  const sum = (y: number) => total(records, ...span(y));
  const [ta, tb] = [sum(a), sum(b)];
  if (!ta || !tb) return both.days ? `<p class="hint">${esc(`${seasonLabel(a)} et ${seasonLabel(b)} : ${both.days.replace('les deux années', 'les deux hivers')}.`)}</p>` : '';
  const raw = pctChange(ta, tb);
  let tbEq: number | null = null;
  let colder = '';
  if (climate && weather) {
    const da = djuBetween(weather, ...span(a)).dju;
    const db = djuBetween(weather, ...span(b)).dju;
    tbEq = atColdOf(records, weather, span(a), span(b));
    if (tbEq !== null) {
      colder =
        db > da * 1.02
          ? `L'hiver ${seasonLabel(b)} était plus froid.`
          : da > db * 1.02
            ? `L'hiver ${seasonLabel(a)} était plus froid.`
            : 'Les deux hivers ont eu à peu près le même froid.';
    }
  }
  const eq = tbEq !== null ? pctChange(ta, tbEq) : null;
  const money = (y: number) => {
    const c = costOf(records, ...span(y));
    return c !== null ? `${esc(fmtEur(c))} <small class="muted">hors abonnement</small>` : undefined;
  };
  const tiles =
    tbEq !== null
      ? tile({ label: seasonLabel(a), value: fmtKwh(ta), sub: `<small class="muted">mesuré, hiver de référence</small>` }) +
        tile({ label: seasonLabel(b), value: fmtKwh(tbEq), sub: `<small class="muted">à climat égal (mesuré : ${esc(fmtKwh(tb))})</small>` })
      : tile({ label: seasonLabel(a), value: fmtKwh(ta), sub: money(a) }) + tile({ label: seasonLabel(b), value: fmtKwh(tb), sub: money(b) });
  const vs = `vs l'hiver ${seasonLabel(b)}`;
  // #466: the figure says what it counts (« chauffage et eau chaude »), the words of the Accueil's scope
  const words = countedWhat(state.cat);
  const what = `${words[0].toUpperCase()}${words.slice(1)} : `;
  const sentence =
    eq !== null && raw !== null
      ? `${esc(what)}<b>${signedPct(eq)} ${esc(vs)}, à climat égal</b> (${signedPct(raw)} mesuré). ${colder}`
      : raw !== null
        ? `${esc(what)}<b>${signedPct(raw)} ${esc(vs)}</b>.`
        : '';
  // #348: the shared tiles of Accueil (#311): side by side when there is room, an amount never cut
  return `<div class="kpis season-tiles">${tiles}</div><p>${sentence}${sentence ? note : ''}</p>${woodSeasons2(records, a, b, both.cut)}`;
}

// ------------------------------------------------------------------ EDF offer comparator
// #555: the comparison itself and its line in Outils are in offer-comparison.ts (first screen).

function simWarning() {
  if (state.simKva === null || !ds!.pmax.size) return '';
  const last = lastDay();
  const from = addDays(minusYears(last), 1);
  const over = [...ds!.pmax].filter(([d, v]) => d >= from && v > state.simKva!).length;
  return over
    ? alertHtml('bad', `Sur 12 mois, votre puissance a dépassé ${state.simKva} kVA pendant ${plural(over, 'jour')} : avec cet abonnement, le disjoncteur aurait coupé.`)
    : `<p class="hint muted">Sur 12 mois, votre pic n'a jamais dépassé ${state.simKva} kVA.</p>`;
}

/** The power list of the comparator (« celle de mon contrat », « simuler 9 kVA »…). */
function powerControl(): string {
  return `<div class="controls">
      <label class="select select-labelled">Puissance<select data-set="simKva">
        <option value="" ${state.simKva === null ? 'selected' : ''}>celle de mon contrat</option>
        ${[6, 9, 12, 15, 18].map((k) => `<option value="${k}" ${state.simKva === k ? 'selected' : ''}>simuler ${k} kVA</option>`).join('')}
      </select></label>
    </div>
    <p class="hint muted">La puissance de l'abonnement se compte en ${term('kva')}.</p>`;
}

/** Why the offers are not compared: nothing collected yet, or no day of the archive they cover (#1026). */
const noComparison = () =>
  ds!.offers.size && ds!.tempo.rows.length
    ? 'Pas encore de comparaison : aucun jour relevé des 12 derniers mois n’a à la fois un tarif réglementé et une couleur Tempo connus.'
    : 'Comparateur disponible avec les tarifs réglementés et les jours Tempo (prochaine collecte).';

function comparatorCard() {
  if (tenant().on) return tenantNote('Le comparateur d\'offres est masqué'); // S-12.6
  if (!ds!.offers.size || !ds!.tempo.rows.length) return '';
  const { all, shown: year, scope } = comparison();
  // #353: a simulated power without regulated tariffs on the period: the card stays, with its list
  // (it used to vanish with it, leaving no way back)
  // #946: nor without one: the page stayed empty (#1035: above 15 kVA, without a Base offer, the two others are compared)
  if (all.hphc.days < MIN_OFFER_DAYS) {
    const kva = state.simKva ?? periodAt(contracts(), lastDay())?.kva ?? 9;
    const { offers, tempo } = ds!;
    const why = noOffersText(kva, offers.get('edf-trv-base') ?? [], offers.get('edf-trv-hphc') ?? [], tempo.rows, daysBetween(firstDay(), lastDay()));
    return `<section class="card"><h2>Quelle offre EDF aurait coûté le moins ?</h2>${powerControl()}<p class="hint" id="offers-none">${esc(why)}${why.startsWith('Comparaison impossible') ? ' Choisissez une autre puissance.' : ''}</p></section>`;
  }
  // #1002: said over the last twelve months, as « Où sont les économies ? » and Outils; the years are in the chart
  const said = year.hphc.days ? year : all;
  const span = !year.hphc.days ? 'sur la période' : year.hphc.days >= 360 ? 'sur les 12 derniers mois' : `sur les ${year.hphc.days} jours chiffrables des 12 derniers mois`;
  const tot = (k: 'base' | 'hphc' | 'tempo') => said[k].energy + said[k].subscription;
  const best = comparedOffers(said).reduce<'base' | 'hphc' | 'tempo'>((a, b) => (tot(b) < tot(a) ? b : a), 'hphc');
  const names = { base: 'Base', hphc: 'Heures pleines / creuses', tempo: 'Tempo' };
  const diff = tot('hphc') - tot(best);
  return `<section class="card">
    <h2>Quelle offre EDF aurait coûté le moins ? <small class="muted">tarifs réglementés, ${WITH_SUBSCRIPTION}, ${scope === 'logement' ? 'tout le logement' : 'radiateurs et chauffe-eau'}, ${said.hphc.days} jours</small></h2>
    <p class="period-total">${
      best === 'hphc'
        ? `Votre option <strong>heures pleines / creuses</strong> a été la moins chère ${span}.`
        : `En <strong>${names[best]}</strong>, vous auriez payé <strong>${fmtEur(diff)}</strong> de moins qu'en heures pleines / creuses ${span}.`
    }</p>
    ${powerControl()}
    ${simWarning()}
    ${said.base.days ? '' : `<p class="hint" id="offers-nobase">${esc(NO_BASE_TEXT)}</p>`}
    <div class="chart" id="offers-chart" role="img" aria-label="Écart de coût de ${said.base.days ? 'Base et de Tempo' : 'Tempo'} avec votre offre heures pleines / creuses, par année"></div>
    <div id="offers-table"></div>
    <p class="hint muted">Recalcul jour par jour aux tarifs réglementés en vigueur (CRE, open data), abonnement compris, ${state.simKva === null ? 'avec la puissance de votre contrat' : `à la puissance simulée (${state.simKva} kVA)`}. Périmètre : ${
      scope === 'logement'
        ? 'tout le logement (compteur Linky) ; les heures creuses des autres usages sont supposées réparties sur la journée (8 h sur 24)'
        : 'radiateurs et chauffe-eau seulement (ajoutez le Linky pour tout le logement)'
    }. Tempo : couleur réelle de chaque jour, <strong>sans changer vos habitudes</strong> (en pratique on décale ou réduit sa consommation les jours rouges). L'EJP, fermé aux nouveaux clients depuis 1998, n'est pas publié en open data.</p>
  </section><div id="market-zone"></div>`; // #798: an offer typed by hand
}

function drawComparator() {
  const el = document.getElementById('offers-chart');
  if (!el) return;
  const { perYear } = comparison();
  const rows = perYear.filter((p) => p.r.hphc.days > 0);
  // #1035: a year without a Base total (above 15 kVA) has no bar and no figure, never 0 €
  const cost = (r: (typeof rows)[number]['r'], k: 'base' | 'hphc' | 'tempo') => Math.round(r[k].energy + r[k].subscription);
  const hasBase = rows.some((p) => p.r.base.days > 0);
  // #306: the gap to the current offer (heures pleines / creuses) is the question; grouped bars
  // of 1 800 € hid a 15 € gap. Neutral colours: no offer wears a usage or room colour (#300).
  const days = rows.map((p) => (p.r.hphc.days < 360 ? `${p.r.hphc.days} jours de données` : null));
  const gap = (k: 'base' | 'tempo') => rows.map((p) => (p.r[k].days ? cost(p.r, k) - cost(p.r, 'hphc') : null));
  const ser: Series[] = [
    ...(hasBase ? [{ name: 'Base', color: cssVar('--series-reference'), data: gap('base'), notes: days, measure: 'sum' as const }] : []),
    { name: 'Tempo', color: cssVar('--series-measure'), data: gap('tempo'), notes: days, measure: 'sum' },
  ];
  barChart(el, {
    labels: rows.map((p) => String(p.y)),
    series: ser,
    stacked: false,
    price: null,
    unit: '€',
    partial: rows.map((p) => p.r.hphc.days < 360),
    mark: { value: 0, label: '' },
  });
  chartCaption(el, 'Écart avec votre offre heures pleines / creuses (ligne 0) : sous zéro, l’offre aurait coûté moins cher ; au-dessus, plus cher. Barres hachurées : année incomplète.');
  document.getElementById('offers-table')!.innerHTML = html(tableToggle(
    table(
      ['Année', ...(hasBase ? ['Base'] : []), 'Heures pleines / creuses', 'Tempo'],
      rows.map((p) => [String(p.y), ...(hasBase ? [p.r.base.days ? fmtEur(cost(p.r, 'base')) : 'non comparée'] : []), fmtEur(cost(p.r, 'hphc')), fmtEur(cost(p.r, 'tempo'))]),
    ),
  ));
}

// ------------------------------------------------------------------ events
/** Year chips. Returns true when the click belonged to this view. */
export function handleClick(btn: HTMLElement): boolean {
  if (btn.dataset.season || btn.dataset.year) chipsOpen = true;
  if (btn.dataset.season) {
    // #298: season chips, the current season included
    const y = Number(btn.dataset.season);
    const shown = [...btn.parentElement!.querySelectorAll<HTMLElement>('[data-season][aria-pressed=true]')].map((b) => Number(b.dataset.season));
    const cur = new Set(shown);
    if (cur.has(y)) cur.delete(y);
    else cur.add(y);
    setState({ compareSeasons: [...cur].sort() });
    return true;
  }
  if (!btn.dataset.year) return false;
  const y = Number(btn.dataset.year);
  const cur = new Set(state.compareYears);
  if (cur.has(y)) cur.delete(y);
  else cur.add(y);
  setState({ compareYears: [...cur].sort() });
  return true;
}

/** Simulated power and climate toggle. Returns true when the change belonged to this view. */
export function handleChange(t: HTMLInputElement | HTMLSelectElement): boolean {
  if (t.dataset.set === 'compareMode') {
    const mode = COMPARE_MODES.find(([v]) => v === t.value)?.[0];
    if (mode) setState({ compareMode: mode });
    return true;
  }
  if (t.dataset.set === 'simKva') {
    setState({ simKva: t.value ? Number(t.value) : null });
    return true;
  }
  if (t.dataset.toggle === 'climate') {
    setState({ climate: (t as HTMLInputElement).checked });
    return true;
  }
  return false;
}
