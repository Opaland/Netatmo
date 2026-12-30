// #311 / #302: Accueil, rebuilt after docs/design/maquettes/accueil.html. One period for the
// whole screen (Mois · Saison · 12 mois · Année) and the line that says what is counted; the
// verdict in euros with its gauge (spent, expected at this date, hatched projection); three
// tiles, each with its named reference; the annual budget; the alerts grouped; « Ce qui a
// compté »; the thread of days (the last seven measured, the next ones expected, #884); the
// summary of the AI analysis.
// What does not answer « où en suis-je ? » lives elsewhere and is reached by a link:
// « Consommation en détail » (day, week, room, table) in Historique, Linky in Usages,
// invoice and analysis in Outils, budget inputs and CO₂ in ⚙ Objectifs.
import { type DayRecord, addDays, minusYears, pairOf, pctChange, total } from '../aggregate';
import { type Verdict, projectYear } from '../analysis';
import { activeRooms, ds, state } from '../app';
import { comparison, gauge, howDetails, legend, list, periodBar, tile } from '../components';
import { type HomePeriod, screenPeriod } from '../period-default';
import { CATEGORY, NO_REFERENCE, PERIOD, andList, dayShort, localDay, monthLong, ofMonth, signedPct, vsLabel } from '../glossary';
import {
  HOME_PERIODS,
  type HomeRange,
  changeText,
  countedLine,
  countedWhat,
  countedRows,
  expectedLabel,
  homeRange,
  periodPhrase,
  restOfPeriod,
  scopeSentences, scopeTitle,
  leftOut,
  WOOD_INCLUDED,
  WOOD_WORDS,
  verdictWords,
  writtenGap,
} from '../home';
import { lazyCard } from '../lazy';
import { type StripDay, stripModel, stripSvg, stripTicks } from '../month-strip';
import { routeKey } from '../router';
import { PACE_MIN_DAYS } from '../periods';
import { projectedCost } from '../synthese';
import { html } from '../trusted';
import { avgPrice, costOf, esc, firstDay, fmtEur, fmtKwh, lastDay, roomColor } from '../ui';
import { yoyGapNote } from './quality';
import { leftName, leftReasons, offlineEstimate, offlineInfo, offlineLine, offlineNow, offlineRun, stoppedIn } from './offline-rooms';
import { offlineText, pairedRecords, runStart, unreadDays, withLostDays } from '../room-offline';
import { type Scope, fmtMoney, homeScope, money, spentIn, yoy } from './verdict-scope';
import { stoveName, verdictWood, woodOver } from './wood-state';
import { WOOD_ROOM, woodSpread } from '../wood';
import { colderSentence } from './cold-verdict';
import { renewLines } from './renew';
import { todoSection } from './todo';
import { namesList, offlineItem, renewItem } from '../todo';
import type { SourceStatus } from '../settings';
import { GEAR, icon } from '../icons';
import { billTile } from '../bill';
import { BILL_HREF, billNow } from './bill-state';

const ord = (day: string) => (Number(day.slice(8, 10)) === 1 ? '1er' : String(Number(day.slice(8, 10))));
const END_LABEL = { month: 'fin du mois', season: 'fin de saison', year: "fin d'année", '12m': '' } as const;

export function renderHome(view: HTMLElement, records: DayRecord[]) {
  const last = lastDay();
  const r = homeRange(screenPeriod('accueil', state.home), last, firstDay());
  const all = activeRooms().length;
  const n = state.rooms ? state.rooms.length : all;
  const narrowed = state.cat !== 'all' || n !== all;
  // #346, #383: the verdict leaves out the rooms offline over the period or a year earlier;
  // #433: with a stove declared and wood bought, it counts the heating electricity + wood
  const wood = verdictWood(state.cat, state.rooms);
  const sc = homeScope(records, r.from, r.to, wood);
  const scope = scopeSentences(scopeTitle(r), countedLine({ cat: state.cat, rooms: n, allRooms: all, euros: sc.spent.unit === '€' }));
  view.innerHTML = html`
  <h1 class="sr-only" id="page-title" tabindex="-1">Accueil</h1>
  ${periodBar({ screen: 'accueil', value: r.period, options: HOME_PERIODS, scope, after: narrowed ? ` <button type="button" class="link" data-filter-reset>Tout compter</button>` : '' })}
  ${verdictBlock(r, sc, wood)}
  ${tiles(records, last, wood, r.period)}
  <div id="budget-zone"></div>
  ${todoSection([offlineItem(offlineNow().map((o) => ({ name: o.name, since: dayShort(o.run.from, o.run.from.slice(0, 4) !== last.slice(0, 4)), href: `#${routeKey({ page: 'piece', room: o.id })}` })), '#pieces'), renewItem(renewLines((ds!.meta as { sources?: Record<string, SourceStatus> }).sources, localDay()), '#parametres-sources')])}
  <div id="cold-zone"></div>
  ${ds!.meta.has_day_notes ? '<div id="day-note-zone"></div>' : ''}
  <div id="gains-zone"></div>
  <div id="acts-home"></div>
  ${countedCard(records, r)}
  <section class="card" id="thread-card" aria-labelledby="thread-title" aria-busy="true"><div class="card-head"><h2 id="thread-title">Le chauffage, jour après jour</h2></div></section>
  ${ds!.insights ? '<section class="card insight" id="insight-card" aria-busy="true"><h2>Analyse du mois</h2></section>' : ''}`;
  // #726: « Cette semaine », the last seven complete days, folded under the tiles (D126), on demand
  void lazyCard(() => import('./week'), (m) => m.fillWeek(document.getElementById('week-zone'), records), { zone: 'week-zone', what: 'Cette semaine' });
  // #884 (direction D): the thread of days, measured then expected, where the twelve months of
  // « Consommation et froid » were (two value axes; the months live in Historique)
  void lazyCard(() => import('./week'), (m) => m.fillThread(document.getElementById('thread-card'), records), { zone: 'thread-card', what: 'Le chauffage, jour après jour' });
  // #884 (direction D, the adviser first): the largest gain the app already computes, the last row
  // of « À faire » (D166), leading to « Où sont les économies ? »; nothing when no gain is known
  void lazyCard(() => import('./gestes'), (m) => m.addGains(), { zone: 'gains-zone', what: 'Ce qui vaut le coup' });
  // #808: one line at most, when a noted action has a new result or one to come
  void lazyCard(() => import('./mes-gestes'), (m) => m.fillActsHome(document.getElementById('acts-home')), { zone: 'acts-home', what: 'Mes gestes' });
  // the annual budget (gauge, set in ⚙ Objectifs) and the new regulated tariff (an alert), on demand (S-7.10)
  void lazyCard(() => import('./budget'), (m) => m.fillHome(), { zone: 'budget-zone', what: 'Budget et nouveau tarif' });
  // S-12.5: prolonged cold in a room followed, in « À faire » (D140)
  void lazyCard(() => import('./coldalert'), (m) => m.mountColdTodo(), { zone: 'cold-zone', what: 'Alerte froid prolongé' });
  // #720: « Pourquoi ce jour-là ? », the day after an unusual day the AI explained
  if (ds!.meta.has_day_notes) void lazyCard(() => import('./daynote'), (m) => m.mountHomeNote(document.getElementById('day-note-zone'), last), { zone: 'day-note-zone', what: 'Pourquoi ce jour-là ?' });
  // S-5.7: the AI analysis in two sentences; the whole text, its archive and what was sent in Outils
  if (ds!.insights) void lazyCard(() => import('./insight'), (m) => m.mountInsight(document.getElementById('insight-card'), true), { zone: 'insight-card', what: 'Analyse IA' });
}

// ------------------------------------------------------------------ verdict and gauge
/** Spent, expected and projected at the end of the period, in the unit of the screen. */
function projection(records: DayRecord[], r: HomeRange, v: Verdict | null, spent: ReturnType<typeof money>, missed: number): number | null {
  if (r.period === '12m') return null;
  const price = spent.unit === '€' ? (spent.kwh > 0 ? spent.value / spent.kwh : avgPrice(records)) : null;
  // a hole of an earlier year is no saving to come
  const whole = withLostDays(records, offlineInfo().lost, firstDay(), minusYears(r.end));
  if (r.period === 'year') {
    const p = projectYear(whole, r.to, undefined, missed);
    if (!p) return null;
    return spent.unit === '€' ? projectedCost(spent.value, p.ytd, p.projected, price) : p.projected;
  }
  const toCome = restOfPeriod(whole, r.to, r.end, firstDay(), v ? v.actual / v.expected : 1);
  if (toCome === null) return null;
  const rest = toCome + missed;
  return spent.value + (spent.unit === '€' ? (price === null ? 0 : rest * price) : rest);
}

/** #337: « Pourquoi ? » under the verdict, to the explanation of the month shown. */
function explainLink(r: HomeRange): string {
  if (r.period !== 'month') return ''; // #1000: it explains a month; under a year it answered for the last month only
  const ym = r.to.slice(0, 7);
  const before = `${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`;
  // #346: a radiator switched off for a stove: the fall comes from it, said in the link (#311: inline, the screen holds in three)
  const stove = [...stoppedIn(r.from, r.to), ...stoppedIn(minusYears(r.from), minusYears(r.to))].filter((x, k, a) => a.findIndex((y) => y.id === x.id) === k);
  const text = stove.length ? 'Pourquoi ? (poêle)' : 'Pourquoi ?'; // #311: short, the stove is named in the label and on the page
  return ` <a class="link verdict-link" href="#${routeKey({ page: 'outil', tool: 'expliquer', month: ym })}">${esc(text)}<span class="sr-only">${esc(` L’écart ${ofMonth(ym)} avec ${monthLong(before)} expliqué${stove.length ? `, dont le poêle (${stove.map((x) => x.name).join(', ')})` : ''}`)}</span></a>`;
}


/**
 * #383: one scope for the whole verdict — title, sentence, gauge, % and projection: the rooms
 * left out of the comparison (offline over the period or a year earlier, #346) are left out of
 * every figure, and named in the sentence (« hors Chambre enfant, hors ligne »).
 */
function verdictBlock(r: HomeRange, sc: Scope, wood: Map<string, [number, number]> | null = null): string {
  const { records, spent, v, left } = sc;
  const said = leftSaid(left, r.from, r.to);
  const end = projection(records, r, v, spent, sc.missed);
  if (!v || !sc.m) {
    const amount = spent.unit === '€' ? fmtEur(spent.value) : fmtKwh(spent.kwh);
    const what = `<b class="num">${esc(amount)}</b>${
      sc.wood ? ` ${WOOD_WORDS}${spent.unit === '€' ? ` (${esc(fmtKwh(spent.kwh))})` : ''}` : `${spent.unit === '€' ? ` (${esc(fmtKwh(spent.kwh))})` : ''} ${spent.unit === '€' ? 'dépensés' : 'consommés'}`
    }${said.html ? ` ${said.html},` : ''}${sc.unmeasured.phrase ? ` ${esc(sc.unmeasured.phrase)},` : ''} ${esc(periodPhrase(r))}`;
    return `<section class="verdict" aria-labelledby="verdict-title">
    <span class="verdict-icon" aria-hidden="true">·</span>
    <div><h2 class="verdict-title" id="verdict-title">${esc(amount)} ${esc(periodPhrase(r))}</h2>
    <p class="verdict-sub">${what}. ${sc.few ? `Trop peu de jours relevés pour comparer aux années passées (${esc(sc.few)}).` : 'Pas encore d’année précédente sur ces dates : la comparaison viendra avec un an de données.'}${offlineNote(said.offline)}</p></div>
  </section>`;
  }
  const m = sc.m;
  const gap = writtenGap(m);
  const mark = icon(gap < 0 ? 'down' : gap > 0 ? 'up' : 'equal', 'inline');
  const ref = v.climate ? 'à météo comparable' : 'd’après les années passées';
  const max = Math.max(m.actual, m.expected, end ?? 0) || 1;
  const endTxt = end !== null && END_LABEL[r.period] ? `${END_LABEL[r.period]} ≈ ${fmtMoney(end, m.unit)}` : '';
  const w = verdictWords(m, left, periodPhrase(r), ref, sc.wood, said.cut);
  const label = `${scopeTitle(r)}${said.text ? `, ${said.text}` : ''} : ${w.spent} ${sc.wood ? WOOD_WORDS : m.unit === '€' ? 'dépensés' : 'consommés'}, ${w.expectedAmount} attendus à cette date${
    endTxt ? `, environ ${fmtMoney(end!, m.unit)} prévus à la ${END_LABEL[r.period]}` : ''
  }`;
  const g = gauge({
    label,
    value: m.actual,
    max: max * 1.04,
    expected: m.expected,
    projected: end,
    color: '--series-measure',
    // #749: the gauge starts at a bare « 0 »: « 0 € » read as one more amount of the month
    scale: ['0', `attendu au ${dayShort(r.to)} : ${w.expectedAmount}`, ...(endTxt ? [endTxt] : [])],
  });
  // #1195: said of a month announced as a saving (#311: inline, the screen holds in three)
  const colder = r.period === 'month' && gap < 0 ? colderSentence(sc, r.from, r.to) : '';
  // direction D (D139): on « Mois », the month as one column a day in place of the gauge
  const body = r.period === 'month' ? monthStrip(r, sc, sc.wood ? wood : null, m.expected, end, label, endTxt) : g;
  return `<section class="verdict verdict-${m.level}" aria-labelledby="verdict-title">
    <span class="verdict-icon" aria-hidden="true">${mark}</span>
    <div>
      <h2 class="verdict-title" id="verdict-title">${esc(w.headline)}</h2>
      <p class="verdict-sub"><b class="num">${esc(w.spent)}</b> ${esc(w.spentVerb)}${said.html ? ` ${said.html},` : ''}${sc.unmeasured.phrase ? ` ${esc(sc.unmeasured.phrase)},` : ''} ${esc(periodPhrase(r))}, pour ${esc(w.expected)}.${sc.lost ? ` ${esc(sc.lost)}.` : ''}${offlineNote(said.offline)}${colder ? ` <span id="verdict-cold">${colder}</span>` : ''}${explainLink(r)}</p>
      ${body}
      ${howDetails(
        'Comment c’est calculé',
        `<p class="hint">Attendu = consommation des mêmes dates des années passées (jusqu'à quatre)${
          v.climate ? ', le chauffage corrigé des degrés-jours (le froid réellement constaté)' : ''
        }, ${m.unit === '€' ? 'au prix payé sur la période' : 'en kWh (prix inconnu)'}. ${
          sc.wood ? `Avec le poêle, le bois de vos achats (${GEAR}Mon logement), ${woodSpread()}, s’ajoute à l’électricité, cette année comme les années passées. ` : ''
        }${
          endTxt ? `La projection ajoute le reste de la période comme les années passées, au rythme constaté${r.period === 'year' ? ` (dès ${PACE_MIN_DAYS} jours relevés)` : ''} ; elle suppose un hiver normal. ` : ''
        }${
          // #900: the dashed line is an average, a colder day above it is not an excess
          r.period === 'month' ? 'La ligne en tirets est l’attendu à cette date réparti également sur les jours écoulés : un jour plus froid que les autres la dépasse sans être un excès. ' : ''
        }${m.unit === '€' ? 'Prix du contrat en vigueur chaque jour, hors abonnement.' : ''}</p>`,
      )}
    </div>
  </section>`;
}

/**
 * Direction D (D139), « le mois en bandes »: each day of the month so far, heating under hot water,
 * on the scope of the verdict, the expected average of a day, and the days to come at the pace of
 * the projection. The columns add up to the amount of the verdict: the electricity is priced as
 * the verdict prices it, and the stove's wood of a day (`wood`: day -> [kWh, €]) counts for what
 * it cost, never at the price of electricity.
 */
function monthStrip(r: HomeRange, sc: Scope, wood: Map<string, [number, number]> | null, expected: number, end: number | null, label: string, endTxt: string): string {
  const unit = sc.spent.unit;
  // the month's records once: a day is then read in a short array
  const elec = sc.records.filter((x) => x.room !== WOOD_ROOM && x.day >= r.from && x.day <= r.to);
  const water = elec.filter((x) => x.cat === 'water_heater');
  const read = new Set(elec.map((x) => x.day));
  // a day without a price in a month told in euros adds none: never its kWh among the euros
  const inUnit = (x: DayRecord[], d: string) => {
    const m = money(x, d, d);
    return unit === 'kWh' ? m.kwh : m.unit === '€' ? m.value : 0;
  };
  const spent: StripDay[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const all = inUnit(elec, d);
    const w = inUnit(water, d);
    const burnt = wood?.get(d);
    spent.push({ day: Number(d.slice(8, 10)), heating: Math.max(0, all - w) + (burnt ? burnt[unit === '€' ? 1 : 0] : 0), water: w, missing: !read.has(d) });
  }
  // the days without a reading are in the projection, not in the days to come
  const missed = sc.missed * (unit === '€' && sc.elec.kwh > 0 ? sc.elec.value / sc.elec.kwh : 1);
  const model = stripModel(spent, Number(r.end.slice(8, 10)), expected, end === null ? null : end - missed);
  const some = (k: 'heating' | 'water') => spent.some((x) => x[k] > 0);
  const perDay = (v: number) => (unit === '€' ? `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : fmtKwh(v));
  const top = spent.reduce((a, x) => (x.heating + x.water > a.heating + a.water ? x : a), spent[0]);
  // the days are said, not only drawn: the average expected, and the dearest day
  // #901: a day without a reading is said, and marked under its column
  const gone = spent.filter((x) => x.missing).map((x) => x.day);
  const goneTxt = gone.length > 3 ? `${gone.length} jours sans relevé` : gone.length ? `sans relevé le ${namesList(gone.map(String))}` : '';
  const said = `${label} ; environ ${perDay(model.expectedPerDay ?? 0)} attendus par jour, jour le plus haut : le ${top.day} (${perDay(top.heating + top.water)})${goneTxt ? ` ; ${goneTxt}` : ''}`;
  return `<div class="month-strip-block"><div>${stripSvg(model, esc(said))}${stripTicks(model)}</div>
  <div aria-hidden="true">${legend([
    ...(some('heating') ? [{ label: sc.wood ? `${CATEGORY.heating}, bois compris` : CATEGORY.heating, color: '--usage-heating' }] : []),
    ...(some('water') ? [{ label: CATEGORY.water, color: '--usage-water' }] : []),
    // #311: the screen holds in three: the legend says what the marks are worth, a day for the line
    { label: `attendu ≈ ${perDay(model.expectedPerDay ?? 0)}/jour`, color: '--text', kind: 'line' as const },
    ...(model.restPerDay !== null && endTxt ? [{ label: endTxt, color: '--text-muted', kind: 'hatch' as const }] : []),
  ])}</div>${goneTxt ? `<p class="hint muted" id="month-strip-gone">${esc(goneTxt.charAt(0).toUpperCase() + goneTxt.slice(1))} (repère sous la colonne) : l’électricité de ${gone.length > 1 ? 'ces jours' : 'ce jour'} n’est pas à zéro, elle n’est pas comptée.</p>` : ''}</div>`;
}

// ------------------------------------------------------------------ tiles (#302: each reference named)
/**
 * D165: the period of the verdict has its amount and its gap to what was expected in the sentence
 * above; its tile says the one thing left, the change on last year, over the same scope. Without a
 * year before, null: the tile keeps its amount.
 */
function changeTile(p: number | null, from: string, to: string, scope: string, gaps: string): string | null {
  if (p === null) return null;
  return tile({
    label: `Par rapport à ${vsLabel(from, to).replace(/^vs /, '')}`,
    value: signedPct(p),
    sub: `${esc(scope)}${gaps}`,
  });
}

function tiles(records: DayRecord[], last: string, wood: Map<string, [number, number]> | null, shown: HomePeriod): string {
  const monthFrom = `${last.slice(0, 8)}01`;
  const yearFrom = `${last.slice(0, 4)}-01-01`;
  const year = Number(last.slice(0, 4));
  // #383: the month tile over the scope of its comparisons (and of the verdict on « Mois »)
  // #749 (D116, proposée) : one amount for « ce mois » on the screen, the verdict's (homeScope
  // `spent`: electricity + the stove's wood, without the rooms out of reach); what it leaves out
  // or adds is said in words in the label (« bois compris », « hors Chambre enfant »), never as a
  // second total (it said 24 € of electricity under « 26 € d’électricité + bois »)
  const ms = homeScope(records, monthFrom, last, wood);
  const mo = ms.spent;
  // #886: the same for the year: the tiles take the scope of the verdict of « Année » (it said
  // 838 € above « Depuis le 1er janvier 891 € », and ≈ 1 106 € above ≈ 1 171 €)
  const ys = homeScope(records, yearFrom, last, wood);
  const yr = ys.spent;
  const yOut = leftOut([...ys.left, ...ys.unmeasured.names]);
  const mOut = leftOut([...ms.left, ...ms.unmeasured.names]); // #570: the rooms out of the verdict, named
  // what a tile counts beyond the electricity of every room, in words; the year's says « même
  // périmètre » when it is the month's, written just above (#311: the screen holds in three)
  const scopeWords = (s: Scope, out: string) => `${s.wood ? `, ${WOOD_INCLUDED}` : ''}${out ? `, ${out.replace(/, hors ligne$/, '')}` : ''}`;
  const mScope = scopeWords(ms, mOut);
  const yScope = scopeWords(ys, yOut);
  const mv = ms.v;
  const versus = (from: string, to: string, w: Map<string, [number, number]> | null = null) => {
    const p = yoy(records, from, to, w);
    return p === null ? `<span class="delta neutral">${(from === monthFrom ? ms : ys).few ? 'trop peu de jours relevés pour comparer' : NO_REFERENCE}</span>` : comparison(p, vsLabel(from, to)) + yoyGapNote(records, from, to);
  };
  // the year-end projection: real cost so far + the kWh still to come (#291)
  const whole = withLostDays(ys.records, offlineInfo().lost, firstDay(), `${year - 1}-12-31`);
  const p = projectYear(whole, last);
  const end = projection(ys.records, homeRange('year', last), ys.v, yr, ys.missed);
  // the year before over the same scope: the same rooms, the wood counted when it counts now
  const prev = spentIn(
    whole.filter((r) => r.room !== WOOD_ROOM), // the wood is added by spentIn, at its own price
    `${year - 1}-01-01`, `${year - 1}-12-31`,
    ys.wood ? wood : null,
    firstDay(),
  );
  const prevFull = firstDay() <= `${year - 1}-01-01` && prev.value > 0;
  const endSub =
    end === null
      ? ''
      : prevFull
        ? comparison(prev.unit === yr.unit ? pctChange(end, prev.value) : pctChange(p!.projected, prev.kwh), `vs ${year - 1} entière`)
        : '';
  const said = (period: HomePeriod, from: string, s: Scope, words: string) =>
    shown === period ? changeTile(yoy(records, from, last, s.wood ? wood : null), from, last, `${countedWhat(state.cat)}${words}`, yoyGapNote(records, from, last)) : null;
  // #802 (D150): the third tile is the whole bill of the home (the Linky meter, subscription included)
  // over the period billed, with the regularisation the monthly payments lead to; it opens its page.
  // Without the meter or a year before, the tile stays the year-end estimate of heating and hot water.
  const now = billNow();
  const bill = typeof now.projection === 'string' ? null : billTile(now.projection, now.month, now.plan, now.monthEnd);
  return `<section class="kpis home-tiles">
    ${said('month', monthFrom, ms, mScope) ?? tile({
      // #383: the scope in the label (beside the amount, no extra line: #311)
      // #466: and what it counts (« chauffage et eau chaude »), the words of the scope line
      label: `${PERIOD.month}, au ${ord(last)}, ${countedWhat(state.cat)}${mScope}`,
      value: fmtMoney(mo.value, mo.unit),
      sub: `${versus(monthFrom, last, ms.wood ? wood : null)}${mv ? `<br>${comparison(mv.pct, expectedLabel(mv.climate))}` : ''}`,
    })}
    ${said('year', yearFrom, ys, yScope) ?? tile({
      label: `${PERIOD.ytd}${yScope && yScope === mScope ? ', même périmètre' : yScope}`,
      value: fmtMoney(yr.value, yr.unit),
      sub: versus(yearFrom, last, ys.wood ? wood : null),
    })}
    ${
      bill
        ? tile({ label: bill.label, value: bill.value, sub: `${bill.month ? `${esc(bill.month)}<br>` : ''}<a class="link" href="${BILL_HREF}">${esc(bill.line)}</a>`, id: 'home-bill' })
        : end === null
          ? ''
          : tile({ label: PERIOD.projection, value: `≈ ${fmtMoney(end, yr.unit)}`, sub: `${endSub}<span class="budget-line" id="budget-line"></span>`, id: 'year-end' })
    }
    <div class="week-zone" id="week-zone"></div>
  </section>`;
}

// ------------------------------------------------------------------ what counted
function countedCard(records: DayRecord[], r: HomeRange): string {
  const byRoom = new Map<string, DayRecord[]>();
  for (const x of records) {
    let a = byRoom.get(x.room);
    if (!a) byRoom.set(x.room, (a = []));
    a.push(x);
  }
  const rooms = activeRooms().filter((x) => byRoom.has(x.id));
  if (!rooms.length) return '';
  const [pf, pt] = [minusYears(r.from), minusYears(r.to)];
  // #1221: euros when the period has prices, and for the change when the year before has them too
  const euros = money(records, r.from, r.to).unit === '€';
  const eurosBoth = euros && money(records, pf, pt).unit === '€';
  const price = avgPrice(records) ?? 0;
  // #346: a room offline counts with its share estimated from the meter, never as 0 or a fall
  const measuredOf = (id: string, f: string, t: string) => (euros ? (costOf(byRoom.get(id)!, f, t) ?? 0) : total(byRoom.get(id)!, f, t));
  const valueOf = (id: string, f: string, t: string) => measuredOf(id, f, t) + (offlineEstimate(id, f, t) ?? 0) * (euros ? price : 1);
  // #1001: the days nobody was read leave both sides of a change (the amount stays what was measured)
  const gone = [...unreadDays(ds!.records, pf, pt)];
  const goneNow = [...unreadDays(ds!.records, r.from, r.to)];
  const cut = new Set([...gone, ...goneNow, ...goneNow.flatMap((d) => pairOf(d) ?? [])]);
  for (let d = r.from; gone.length && d <= r.to; d = addDays(d, 1)) if (cut.has(pairOf(d) ?? d)) cut.add(d);
  // the other days a room lost leave both sides too, unless the meter gives their estimate (a run)
  const paired = pairedRecords(records, r.from, r.to, offlineInfo().lost);
  const comparedOf = (id: string, f: string, t: string) => {
    const mine = offlineRun(id, r.from, r.to) || offlineRun(id, pf, pt) ? byRoom.get(id)!.filter((x) => !cut.has(x.day)) : paired.filter((x) => x.room === id);
    return (eurosBoth ? (costOf(mine, f, t) ?? 0) : total(mine, f, t)) + (offlineEstimate(id, f, t) ?? 0) * (eurosBoth ? price : 1);
  };
  const rows = countedRows(
    rooms.map((x) => x.id),
    valueOf,
    r.from,
    r.to,
    (id) => byRoom.get(id)!.reduce((a, x) => (x.day < a ? x.day : a), r.to),
    cut.size || paired !== records || euros !== eurosBoth ? comparedOf : undefined,
  );
  // a room out of reach is said, never dropped; one switched off on purpose is said under the verdict
  const silent = rooms.filter((x) => offlineRun(x.id, r.from, r.to) && !offlineRun(x.id, r.from, r.to)!.stopped && !rows.some((y) => y.id === x.id));
  if (!rows.length && !silent.length) return '';
  const vs = vsLabel(r.from, r.to);
  const off = (id: string) => offlineRun(id, r.from, r.to) ?? offlineRun(id, minusYears(r.from), minusYears(r.to));
  const cat = new Map(rooms.map((x) => [x.id, x]));
  const wood = woodRow(records, r, euros);
  return `<section class="card" id="counted-card" aria-labelledby="counted-title">
    <div class="card-head"><h2 id="counted-title">Ce qui a compté</h2><span class="sub muted">${esc(periodPhrase(r))} · part du total</span></div>
    ${list(
      [
        // #366: with the stove's wood, two rooms and the stove (#311: the screen holds in three)
        ...rows.slice(0, wood.length ? 2 : 3).map((x) => {
          const room = cat.get(x.id)!;
          const run = off(x.id);
          const est = run ? offlineEstimate(x.id, r.from, r.to) : null; // « ≈ » before the value: estimated
          return {
            title: room.name,
            sub: run ? offlineText(run, runStart(run).slice(0, 4) !== r.to.slice(0, 4)) : changeText(x.change, vs), // #311: short, one line
            value: `${est !== null ? '≈ ' : ''}${euros ? fmtEur(x.value) : fmtKwh(x.value)}`,
            color: roomColor(x.id), // #731 (D114): the colour says the room, as in Pièces
            share: x.share,
            href: `#${routeKey({ page: 'piece', room: x.id })}`,
          };
        }),
        ...wood,
        ...silent.map((x) => ({
          title: x.name,
          sub: offlineLine(x.id, r.from, r.to),
          value: '—',
          color: roomColor(x.id),
          href: `#${routeKey({ page: 'piece', room: x.id })}`,
        })),
      ],
      'Pièces qui ont le plus compté',
    )}
    <p class="card-foot"><a class="link" href="#pieces">Toutes les pièces${rows.length > (wood.length ? 2 : 3) ? ` (${rows.length})` : ''}</a></p>
  </section>`;
}

/**
 * #366: the wood of the stove over the period (it does not go through the meter): its cost, and
 * the whole heating — electricity + wood — with the share of each. One row of « Ce qui a compté »
 * (#311: the screen holds in three).
 */
function woodRow(records: DayRecord[], r: HomeRange, euros: boolean) {
  const wood = woodOver(r.from, r.to);
  if (!wood || wood.kwh < 1) return [];
  const heat = records.filter((x) => x.cat === 'heating');
  const elec = euros ? costOf(heat, r.from, r.to) : null;
  const sub =
    elec !== null
      ? `${Math.round((wood.eur / (elec + wood.eur)) * 100)} % des ${fmtEur(elec + wood.eur)} de chauffage`
      : `${Math.round((wood.kwh / (total(heat, r.from, r.to) + wood.kwh)) * 100)} % des ${fmtKwh(total(heat, r.from, r.to) + wood.kwh)} de chauffage`;
  // #731 (D114): the stove is no room, so no colour square: its name says its usage (proposed, to confirm).
  // #754: a reading link opens a reading page (the evenings of the stove), never a setting
  return [{ title: stoveName(), sub, value: `≈ ${euros ? fmtEur(wood.eur) : fmtKwh(wood.kwh)}`, href: `#${routeKey({ page: 'historique-detail', sub: 'flambees' })}` }];
}

// ------------------------------------------------------------------ rooms offline (#346)
/**
 * #346, #383: the rooms left out of the verdict, said in its sentence, where their absence
 * matters: « ⚠ hors Chambre enfant, hors ligne depuis le 5 nov. » (D140: what to do is a row of « À faire »). One phrase for
 * the scope and the alert (#311: the screen holds in three iPhone screens).
 */
/** #733: the mark of a room left out, before its name (its words say it: « hors … »). */
const WARN = `${icon('warning', 'inline')} `;
/** #1190: the reason is the one of the period (leftReasons), as the vue Proche says it: a room silent a year ago is not « hors ligne ». */
function leftSaid(left: string[], from: string, to: string): { text: string; html: string; offline: string[]; cut: string[] } {
  const reasons = leftReasons(from, to);
  const items = left.map((name) => {
    const { why, since } = reasons.get(name) ?? { why: 'gaps' as const, since: null };
    const words = since
      ? `hors ligne depuis le ${dayShort(since, since.slice(0, 4) !== lastDay().slice(0, 4))}`
      : why === 'cut' ? 'coupée au tableau' : why === 'lastYear' ? 'hors ligne l’an dernier' : 'trop de jours sans relevé';
    return { name, why, words };
  });
  const named = (why: string) => items.filter((x) => x.why === why).map((x) => x.name);
  const offline = named('offline');
  if (!items.length) return { text: '', html: '', offline, cut: [] };
  const text = `hors ${andList(items.map((x) => `${x.name}, ${x.words}`))}`;
  const html = `hors ${andList(items.map((x) => `${x.why === 'offline' ? `<b>${esc(x.name)}</b>` : esc(x.name)}, ${esc(x.words)}`))}`;
  return { text, html: offline.length ? `<span class="verdict-warn">${WARN}${html}</span>` : html, offline, cut: named('cut') };
}

/**
 * #346: a room out of reach for 48 h or more that the verdict does not already name (the rooms
 * it leaves out are said in its sentence; this one is counted on the days it was read, #1000). D140: what to do is a row of « À faire ».
 */
function offlineNote(named: string[] = []): string {
  return offlineNow()
    .filter((o) => !named.map(leftName).includes(o.name))
    .map(
      (o) =>
        ` <span class="verdict-warn">${WARN}<b>${esc(`${o.name} hors ligne depuis le ${dayShort(o.run.from, o.run.from.slice(0, 4) !== lastDay().slice(0, 4))}`)}</b>.</span>`,
    )
    .join('');
}
