// #311 / #302: Accueil, rebuilt after docs/design/maquettes/accueil.html. One period for the
// whole screen (Mois · Saison · 12 mois · Année) and the line that says what is counted; the
// verdict in euros with its gauge (spent, expected at this date, hatched projection); three
// tiles, each with its named reference; the annual budget; the alerts grouped; « Ce qui a
// compté »; consumption with the outdoor temperature; the summary of the AI analysis.
// What does not answer « où en suis-je ? » lives elsewhere and is reached by a link:
// « Consommation en détail » (day, week, room, table) in Historique, Linky in Usages,
// invoice and analysis in Outils, budget inputs and CO₂ in ⚙ Objectifs.
import { type DayRecord, addDays, bucketLabel, minusYears, pctChange, total } from '../aggregate';
import { type Verdict, projectYear } from '../analysis';
import { activeRooms, ds, state } from '../app';
import { barChart, cssVar } from '../charts';
import { comparison, gauge, howDetails, legend, list, periodBar, tile } from '../components';
import { screenPeriod } from '../period-default';
import { CATEGORY, NO_REFERENCE, PERIOD, TEMP, dayShort, localDay, monthLong, vsLabel } from '../glossary';
import {
  HOME_PERIODS,
  type HomeRange,
  changeText,
  countedLine,
  countedWhat,
  countedRows,
  expectedLabel,
  homeRange,
  monthTick,
  monthlyOutdoor,
  periodPhrase,
  restOfPeriod,
  scopeTitle,
  leftOut,
  WOOD_INCLUDED,
  WOOD_WORDS,
  verdictWords,
  writtenGap,
} from '../home';
import { lazyCard } from '../lazy';
import { type StripDay, stripModel, stripSvg, stripTicks } from '../month-strip';
import { routeKey } from '../router';
import { projectedCost } from '../synthese';
import { html } from '../trusted';
import { avgPrice, costAvailable, costOf, esc, firstDay, fmtEur, fmtKwh, lastDay, roomColor, table, tableToggle } from '../ui';
import { chartMarks, yoyGapNote } from './quality';
import { offlineEstimate, offlineLine, offlineNow, offlineRun, stoppedIn } from './offline-rooms';
import { offlineText, runStart } from '../room-offline';
import { type Scope, fmtMoney, homeScope, money, yoy } from './verdict-scope';
import { stoveName, verdictWood, woodOver } from './wood-state';
import { WOOD_ROOM, woodSpread } from '../wood';
import { renewLines } from './renew';
import { todoSection } from './todo';
import { offlineItem, renewItem } from '../todo';
import type { SourceStatus } from '../settings';
import { GEAR, icon } from '../icons';

const ord = (day: string) => (Number(day.slice(8, 10)) === 1 ? '1er' : String(Number(day.slice(8, 10))));
const END_LABEL = { month: 'fin du mois', season: 'fin de saison', year: "fin d'année", '12m': '' } as const;

export function renderHome(view: HTMLElement, records: DayRecord[]) {
  const last = lastDay();
  const r = homeRange(screenPeriod('accueil', state.home), last);
  const all = activeRooms().length;
  const n = state.rooms ? state.rooms.length : all;
  const narrowed = state.cat !== 'all' || n !== all;
  const scope = `${scopeTitle(r)} · ${countedLine({ cat: state.cat, rooms: n, allRooms: all, euros: costAvailable() })}`;
  // #346, #383: the verdict leaves out the rooms offline over the period or a year earlier;
  // #433: with a stove declared and wood bought, it counts the heating electricity + wood
  const wood = verdictWood(state.cat, state.rooms);
  const sc = homeScope(records, r.from, r.to, wood);
  view.innerHTML = html`
  <h1 class="sr-only" id="page-title" tabindex="-1">Accueil</h1>
  ${periodBar({ screen: 'accueil', value: r.period, options: HOME_PERIODS, scope, after: narrowed ? ` <button type="button" class="link" data-filter-reset>Tout compter</button>` : '' })}
  ${verdictBlock(r, sc, wood)}
  ${tiles(records, last, wood)}
  <div id="budget-zone"></div>
  ${todoSection([offlineItem(offlineNow().map((o) => ({ name: o.name, since: dayShort(o.run.from, o.run.from.slice(0, 4) !== last.slice(0, 4)), href: `#${routeKey({ page: 'piece', room: o.id })}` })), '#pieces'), renewItem(renewLines((ds!.meta as { sources?: Record<string, SourceStatus> }).sources, localDay()), '#parametres-sources')])}
  ${ds!.meta.has_day_notes ? '<div id="day-note-zone"></div>' : ''}
  ${countedCard(records, r)}
  ${chartCard(records, r)}
  ${ds!.insights ? '<section class="card insight" id="insight-card" aria-busy="true"><h2>Analyse du mois</h2></section>' : ''}`;
  drawChart(records, r);
  // #726: « Cette semaine », the last seven complete days, folded under the tiles (D126, proposée), on demand
  void lazyCard(() => import('./week'), (m) => m.fillWeek(document.getElementById('week-zone'), records), { zone: 'week-zone', what: 'Cette semaine' });
  // the annual budget (gauge, set in ⚙ Objectifs) and the new regulated tariff (an alert), on demand (S-7.10)
  void lazyCard(() => import('./budget'), (m) => m.fillHome(), { zone: 'budget-zone', what: 'Budget et nouveau tarif' });
  // S-12.5: prolonged cold in a room followed, in « À faire » (D140)
  void lazyCard(() => import('./coldalert'), (m) => m.mountColdBanner(), { zone: 'todo', what: 'Alerte froid prolongé' });
  // #720: « Pourquoi ce jour-là ? », the day after an unusual day the AI explained
  if (ds!.meta.has_day_notes) void lazyCard(() => import('./daynote'), (m) => m.mountHomeNote(document.getElementById('day-note-zone'), last), { zone: 'day-note-zone', what: 'Pourquoi ce jour-là ?' });
  // S-5.7: the AI analysis in two sentences; the whole text, its archive and what was sent in Outils
  if (ds!.insights) void lazyCard(() => import('./insight'), (m) => m.mountInsight(document.getElementById('insight-card'), true), { zone: 'insight-card', what: 'Analyse IA' });
}

// ------------------------------------------------------------------ verdict and gauge
/** Spent, expected and projected at the end of the period, in the unit of the screen. */
function projection(records: DayRecord[], r: HomeRange, v: Verdict | null, spent: ReturnType<typeof money>): number | null {
  if (r.period === '12m') return null;
  const price = spent.unit === '€' ? (spent.kwh > 0 ? spent.value / spent.kwh : avgPrice(records)) : null;
  if (r.period === 'year') {
    const p = projectYear(records, r.to);
    if (!p) return null;
    return spent.unit === '€' ? projectedCost(spent.value, p.ytd, p.projected, price) : p.projected;
  }
  const rest = restOfPeriod(records, r.to, r.end, firstDay(), v ? v.actual / v.expected : 1);
  if (rest === null) return null;
  return spent.value + (spent.unit === '€' ? (price === null ? 0 : rest * price) : rest);
}

/** #337: « Pourquoi ? » under the verdict, to the explanation of the month shown. */
function explainLink(r: HomeRange): string {
  const ym = r.to.slice(0, 7);
  const before = `${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`;
  // #346: a radiator switched off for a stove: the fall comes from it, said in the link (#311: inline, the screen holds in three)
  const stove = [...stoppedIn(r.from, r.to), ...stoppedIn(minusYears(r.from), minusYears(r.to))].filter((x, k, a) => a.findIndex((y) => y.id === x.id) === k);
  const text = stove.length ? 'Pourquoi ? (poêle)' : 'Pourquoi ?'; // #311: short, the stove is named in the label and on the page
  return ` <a class="link verdict-link" href="#${routeKey({ page: 'outil', tool: 'expliquer', month: ym })}">${esc(text)}<span class="sr-only">${esc(` L’écart de ${monthLong(ym)} avec ${monthLong(before)} expliqué${stove.length ? `, dont le poêle (${stove.map((x) => x.name).join(', ')})` : ''}`)}</span></a>`;
}


/**
 * #383: one scope for the whole verdict — title, sentence, gauge, % and projection: the rooms
 * left out of the comparison (offline over the period or a year earlier, #346) are left out of
 * every figure, and named in the sentence (« hors Chambre enfant, hors ligne »).
 */
function verdictBlock(r: HomeRange, sc: Scope, wood: Map<string, [number, number]> | null = null): string {
  const { records, spent, v, left } = sc;
  const end = projection(records, r, v, spent);
  if (!v || !sc.m) {
    const amount = spent.unit === '€' ? fmtEur(spent.value) : fmtKwh(spent.kwh);
    const what = `<b class="num">${esc(amount)}</b>${
      sc.wood ? ` ${WOOD_WORDS}${spent.unit === '€' ? ` (${esc(fmtKwh(spent.kwh))})` : ''}` : `${spent.unit === '€' ? ` (${esc(fmtKwh(spent.kwh))})` : ''} ${spent.unit === '€' ? 'dépensés' : 'consommés'}`
    }${left.length ? ` ${scopeHtml(left)},` : ''}${sc.unmeasured.phrase ? ` ${esc(sc.unmeasured.phrase)},` : ''} ${esc(periodPhrase(r))}`;
    return `<section class="verdict" aria-labelledby="verdict-title">
    <span class="verdict-icon" aria-hidden="true">·</span>
    <div><h2 class="verdict-title" id="verdict-title">${esc(amount)} ${esc(periodPhrase(r))}</h2>
    <p class="verdict-sub">${what}. Pas encore d'année précédente sur ces dates : la comparaison viendra avec un an de données.${offlineNote(left)}</p></div>
  </section>`;
  }
  const m = sc.m;
  const gap = writtenGap(m);
  const mark = icon(gap < 0 ? 'down' : gap > 0 ? 'up' : 'equal', 'inline');
  const ref = v.climate ? 'à météo comparable' : 'd’après les années passées';
  const max = Math.max(m.actual, m.expected, end ?? 0) || 1;
  const endTxt = end !== null && END_LABEL[r.period] ? `${END_LABEL[r.period]} ≈ ${fmtMoney(end, m.unit)}` : '';
  const w = verdictWords(m, left, periodPhrase(r), ref, sc.wood);
  const out = leftOut(left);
  const label = `${scopeTitle(r)}${out ? `, ${out}` : ''} : ${w.spent} ${sc.wood ? WOOD_WORDS : m.unit === '€' ? 'dépensés' : 'consommés'}, ${w.expectedAmount} attendus à cette date${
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
  // direction D (D139): on « Mois », the month as one column a day in place of the gauge
  const body = r.period === 'month' ? monthStrip(r, sc, sc.wood ? wood : null, m.expected, end, label, endTxt) : g;
  return `<section class="verdict verdict-${m.level}" aria-labelledby="verdict-title">
    <span class="verdict-icon" aria-hidden="true">${mark}</span>
    <div>
      <h2 class="verdict-title" id="verdict-title">${esc(w.headline)}</h2>
      <p class="verdict-sub"><b class="num">${esc(w.spent)}</b> ${esc(w.spentVerb)}${left.length ? ` ${scopeHtml(left)},` : ''}${sc.unmeasured.phrase ? ` ${esc(sc.unmeasured.phrase)},` : ''} ${esc(periodPhrase(r))}, pour ${esc(w.expected)}.${offlineNote(left)}${explainLink(r)}</p>
      ${body}
      ${howDetails(
        'Comment c’est calculé',
        `<p class="hint">Attendu = consommation des mêmes dates des années passées (jusqu'à quatre)${
          v.climate ? ', le chauffage corrigé des degrés-jours (le froid réellement constaté)' : ''
        }, ${m.unit === '€' ? 'au prix payé sur la période' : 'en kWh (prix non renseignés)'}. ${
          sc.wood ? `Avec le poêle, le bois de vos achats (${GEAR}Mon logement), ${woodSpread()}, s’ajoute à l’électricité, cette année comme les années passées. ` : ''
        }${
          endTxt ? `La projection ajoute le reste de la période comme les années passées, au rythme constaté ; elle suppose un hiver normal. ` : ''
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
  const spent: StripDay[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const all = money(elec, d, d).value;
    const w = money(water, d, d).value;
    const burnt = wood?.get(d);
    spent.push({ day: Number(d.slice(8, 10)), heating: Math.max(0, all - w) + (burnt ? burnt[unit === '€' ? 1 : 0] : 0), water: w });
  }
  const model = stripModel(spent, Number(r.end.slice(8, 10)), expected, end);
  const some = (k: 'heating' | 'water') => spent.some((x) => x[k] > 0);
  const perDay = (v: number) => (unit === '€' ? `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : fmtKwh(v));
  const top = spent.reduce((a, x) => (x.heating + x.water > a.heating + a.water ? x : a), spent[0]);
  // the days are said, not only drawn: the average expected, and the dearest day
  const said = `${label} ; environ ${perDay(model.expectedPerDay ?? 0)} attendus par jour, jour le plus haut : le ${top.day} (${perDay(top.heating + top.water)})`;
  return `<div class="month-strip-block"><div>${stripSvg(model, esc(said))}${stripTicks(model)}</div>
  <div aria-hidden="true">${legend([
    ...(some('heating') ? [{ label: sc.wood ? `${CATEGORY.heating}, bois compris` : CATEGORY.heating, color: '--usage-heating' }] : []),
    ...(some('water') ? [{ label: CATEGORY.water, color: '--usage-water' }] : []),
    // #311: the screen holds in three: the legend says what the marks are worth, a day for the line
    { label: `attendu ≈ ${perDay(model.expectedPerDay ?? 0)}/jour`, color: '--text', kind: 'line' as const },
    ...(model.restPerDay !== null && endTxt ? [{ label: endTxt, color: '--text-muted', kind: 'hatch' as const }] : []),
  ])}</div></div>`;
}

// ------------------------------------------------------------------ tiles (#302: each reference named)
function tiles(records: DayRecord[], last: string, wood: Map<string, [number, number]> | null): string {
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
  const yr = money(records, yearFrom, last);
  const mv = ms.v;
  const mOut = leftOut([...ms.left, ...ms.unmeasured.names]); // #570: the rooms out of the verdict, named
  const versus = (from: string, to: string, w: Map<string, [number, number]> | null = null) => {
    const p = yoy(records, from, to, w);
    return p === null ? `<span class="delta neutral">${NO_REFERENCE}</span>` : comparison(p, vsLabel(from, to)) + yoyGapNote(records, from, to);
  };
  // the year-end projection: real cost so far + the kWh still to come (#291)
  const p = projectYear(records, last);
  const price = yr.unit === '€' ? (yr.kwh > 0 ? yr.value / yr.kwh : avgPrice(records)) : null;
  const end = p ? (yr.unit === '€' ? projectedCost(yr.value, p.ytd, p.projected, price) : p.projected) : null;
  const prev = money(records, `${year - 1}-01-01`, `${year - 1}-12-31`);
  const prevFull = firstDay() <= `${year - 1}-01-01` && prev.value > 0;
  const endSub =
    end === null
      ? ''
      : prevFull
        ? comparison(prev.unit === yr.unit ? pctChange(end, prev.value) : pctChange(p!.projected, prev.kwh), `vs ${year - 1} entière`)
        : '';
  return `<section class="kpis home-tiles">
    ${tile({
      // #383: the scope in the label (beside the amount, no extra line: #311)
      // #466: and what it counts (« chauffage et eau chaude »), the words of the scope line
      label: `${PERIOD.month}, au ${ord(last)}, ${countedWhat(state.cat)}${ms.wood ? `, ${WOOD_INCLUDED}` : ''}${mOut ? `, ${mOut.replace(/, hors ligne$/, '')}` : ''}`,
      value: fmtMoney(mo.value, mo.unit),
      sub: `${versus(monthFrom, last, ms.wood ? wood : null)}${mv ? `<br>${comparison(mv.pct, expectedLabel(mv.climate))}` : ''}`,
    })}
    ${tile({ label: PERIOD.ytd, value: fmtMoney(yr.value, yr.unit), sub: versus(yearFrom, last) })}
    ${
      end === null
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
  const euros = costAvailable();
  const price = avgPrice(records) ?? 0;
  // #346: a room offline counts with its share estimated from the meter, never as 0 or a fall
  const measuredOf = (id: string, f: string, t: string) => (euros ? (costOf(byRoom.get(id)!, f, t) ?? 0) : total(byRoom.get(id)!, f, t));
  const valueOf = (id: string, f: string, t: string) => measuredOf(id, f, t) + (offlineEstimate(id, f, t) ?? 0) * (euros ? price : 1);
  const rows = countedRows(
    rooms.map((x) => x.id),
    valueOf,
    r.from,
    r.to,
    (id) => byRoom.get(id)!.reduce((a, x) => (x.day < a ? x.day : a), r.to),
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
      ? `chauffage ≈ ${fmtEur(elec + wood.eur)} : bois ${Math.round((wood.eur / (elec + wood.eur)) * 100)} %`
      : `chauffage ≈ ${fmtKwh(total(heat, r.from, r.to) + wood.kwh)} : bois ${Math.round((wood.kwh / (total(heat, r.from, r.to) + wood.kwh)) * 100)} %`;
  // #731 (D114): the stove is no room, so no colour square: its name says its usage (proposed, to confirm).
  // #754: a reading link opens a reading page (the evenings of the stove), never a setting
  return [{ title: stoveName(), sub, value: `≈ ${euros ? fmtEur(wood.eur) : fmtKwh(wood.kwh)}`, href: `#${routeKey({ page: 'historique-detail', sub: 'flambees' })}` }];
}

// ------------------------------------------------------------------ rooms offline (#346)
/**
 * #346, #383: the rooms left out of the verdict, said in its sentence, where their absence
 * matters: « ⚠ hors Chambre enfant, hors ligne depuis le 5 nov. (que faire ?) ». One phrase for
 * the scope and the alert (#311: the screen holds in three iPhone screens).
 */
/** #733: the mark of a room left out, before its name (its words say it: « hors … »). */
const WARN = `${icon('warning', 'inline')} `;
function scopeHtml(left: string[]): string {
  if (!left.length) return '';
  const now = offlineNow();
  const items = left.map((name) => {
    const o = now.find((x) => x.name === name);
    return o
      ? `<b>${esc(name)}</b>, hors ligne depuis le ${esc(dayShort(o.run.from, o.run.from.slice(0, 4) !== lastDay().slice(0, 4)))} (<a class="link" href="#${routeKey({ page: 'piece', room: o.id })}">que faire ?</a>)`
      : `${esc(name)}, hors ligne`;
  });
  const text = `hors ${items.length < 2 ? items[0] : `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`}`;
  return left.some((name) => now.some((x) => x.name === name)) ? `<span class="verdict-warn">${WARN}${text}</span>` : text;
}

/**
 * #346: a room out of reach for 48 h or more that the verdict does not already name (the rooms
 * it leaves out are said in its sentence), with a link to what to do.
 */
function offlineNote(named: string[] = []): string {
  return offlineNow()
    .filter((o) => !named.includes(o.name))
    .map(
      (o) =>
        ` <span class="verdict-warn">${WARN}<b>${esc(`${o.name} hors ligne depuis le ${dayShort(o.run.from, o.run.from.slice(0, 4) !== lastDay().slice(0, 4))}`)}</b>, ${esc('non comptée')} (<a class="link" href="#${routeKey({ page: 'piece', room: o.id })}">que faire ?</a>).</span>`,
    )
    .join('');
}

// ------------------------------------------------------------------ consumption and cold
interface ChartData {
  months: string[];
  heat: (number | null)[];
  water: (number | null)[];
  temp: (number | null)[];
}
function chartData(records: DayRecord[], r: HomeRange): ChartData {
  const last = r.to;
  const idx = new Map(r.months.map((k, i) => [k, i]));
  const heat = r.months.map((k) => (`${k}-01` > last ? null : 0)) as (number | null)[];
  const water = heat.slice();
  for (const x of records) {
    if (x.day < r.chartFrom || x.day > last) continue;
    const i = idx.get(x.day.slice(0, 7));
    if (i === undefined) continue;
    if (x.cat === 'water_heater') water[i] = (water[i] ?? 0) + x.kwh;
    else heat[i] = (heat[i] ?? 0) + x.kwh;
  }
  const round = (a: (number | null)[]) => a.map((v) => (v === null ? null : Math.round(v)));
  return { months: r.months, heat: round(heat), water: round(water), temp: monthlyOutdoor(ds!.weather, r.months, last) };
}

const chartWindow = (r: HomeRange) =>
  r.period === 'season' ? `saison ${r.chartFrom.slice(0, 4)}–${r.chartTo.slice(0, 4)}, de septembre à août` : r.period === 'year' ? `année ${r.to.slice(0, 4)}` : PERIOD['12m'].toLowerCase();

function chartCard(records: DayRecord[], r: HomeRange): string {
  const to = r.chartTo < r.to ? r.chartTo : r.to;
  const sum = money(records, r.chartFrom, to);
  const heat = total(records.filter((x) => x.cat !== 'water_heater'), r.chartFrom, to);
  const water = sum.kwh - heat;
  const d = chartData(records, r);
  const current = r.to.slice(0, 7);
  const partial = d.months.includes(current) && addDays(r.to, 1).slice(0, 7) === current;
  const days = Number(r.to.slice(8, 10));
  const hp = sum.kwh ? Math.round((heat / sum.kwh) * 100) : 0;
  const hasTemp = d.temp.some((t) => t !== null);
  // #466: the period is in the heading (« 12 derniers mois », « saison 2026–2027… », « année 2026 »):
  // the total says only where it stops, on one line — the line the month tile took to say what it counts
  const heading = r.period === 'month' ? `${chartWindow(r)}, pour situer le mois` : chartWindow(r);
  const rows = d.months
    .map((k, i) => (d.heat[i] === null ? null : [esc(monthTick(k, 0)), d.heat[i] ?? 0, d.water[i] ?? 0, (d.heat[i] ?? 0) + (d.water[i] ?? 0), d.temp[i] === null ? '—' : String(d.temp[i]).replace('.', ',')]))
    .filter((x): x is (string | number)[] => x !== null)
    .reverse();
  return `<section class="card" id="consumption-card" aria-labelledby="consumption-title">
    <div class="card-head"><h2 id="consumption-title">Consommation et froid</h2><span class="sub muted">${esc(heading)}</span></div>
    <p class="period-total"><strong>${esc(fmtMoney(sum.value, sum.unit))}</strong>${sum.unit === '€' ? ` · ${esc(fmtKwh(sum.kwh))}` : ''} au ${esc(dayShort(to, true))}</p>
    ${heat > 0 && water > 0 ? `<div class="share" aria-hidden="true"><span style="flex:${hp};background:var(--usage-heating)"></span><span style="flex:${100 - hp};background:var(--usage-water)"></span></div>` : ''}
    ${legend([
      ...(heat > 0 ? [{ label: water > 0 ? `${CATEGORY.heating} ${hp} %` : CATEGORY.heating, color: '--usage-heating' }] : []),
      ...(water > 0 ? [{ label: heat > 0 ? `${CATEGORY.water} ${100 - hp} %` : CATEGORY.water, color: '--usage-water' }] : []),
      ...(partial ? [{ label: `Mois en cours (${days} j)`, color: '--text-muted', kind: 'hatch' as const }] : []),
      ...(hasTemp ? [{ label: TEMP.outdoor, color: '--text', kind: 'line' as const }] : []),
    ])}
    <div class="chart home-chart" id="home-chart" role="img" aria-label="Consommation par mois et ${esc(TEMP.outdoor.toLowerCase())}"></div>
    ${tableToggle(table(['Mois', `${CATEGORY.heating} (kWh)`, `${CATEGORY.water} (kWh)`, 'Total (kWh)', `${TEMP.outdoor} (°C)`], rows))}
    <p class="card-foot"><a class="link" href="#historique">Par jour, semaine ou pièce : Historique</a></p>
  </section>`;
}

function drawChart(records: DayRecord[], r: HomeRange) {
  const el = document.getElementById('home-chart');
  if (!el) return;
  const d = chartData(records, r);
  const marks = chartMarks(records, d.months, r.chartFrom, r.chartTo, 'month');
  const hasTemp = d.temp.some((t) => t !== null);
  barChart(el, {
    labels: d.months.map(monthTick),
    fullLabels: d.months.map((m) => bucketLabel(m, 'month')), // #746: « nov. 2026 » in the summary
    series: [
      ...(d.heat.some((v) => v) ? [{ name: CATEGORY.heating, color: cssVar('--usage-heating'), data: d.heat }] : []),
      ...(d.water.some((v) => v) ? [{ name: CATEGORY.water, color: cssVar('--usage-water'), data: d.water }] : []),
    ],
    stacked: true,
    price: avgPrice(records),
    ...marks,
    flags: undefined, // #394: a cut is a day; Historique marks it, a month bar would only add noise
    legend: false,
    line: hasTemp ? { name: TEMP.outdoor, color: cssVar('--text'), data: d.temp, unit: '°C' } : undefined,
  });
}
