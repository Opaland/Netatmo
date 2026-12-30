// #1197: Air et confort › « Pièces trop chaudes l'été », loaded on demand with its hourly readings (the
// station's, and the radiators' half hours for the rooms without a module). The rules are in ../summer.ts.
import { addDays, minusYears } from '../aggregate';
import { activeRooms, datasetDoc, ds, rawDataset, rawLinks } from '../app';
import { lineChart } from '../charts';
import { type StationHourly, heatedModules, isBedroom, isOutdoor, signed } from '../comfort';
import { alertHtml, countedNote, howDetails, statusLine, waiting } from '../components';
import { type Dataset, isPartial, loadRoom30, loadStationHourly } from '../data';
import { dayLong, fmt1, plural, rangeLabel } from '../glossary';
import { BEDROOMS_ID } from '../household';
import type { Room30 } from '../room30';
import { routeKey } from '../router';
import { DAY_FROM, DAY_TO, HOT_DAY, HOT_NIGHT, type NoSummer, type Peak, READ_HOURS, type RoomSummer, type Source, type Summer, dawn, radiatorHours, roomSummer, stationHours, summerOf } from '../summer';
import { html } from '../trusted';
import { esc, lastDay, moduleColor, nf0, roomColor, table, tableToggle } from '../ui';

interface Loaded {
  station: StationHourly | null;
  r30: Room30 | null;
  partial: boolean;
}

const found = datasetDoc<Loaded>(async (d) => {
  const since = minusYears(summerOf(lastDay()).from);
  const [station, r30] = await Promise.all([
    d.station && (d.meta.station_hourly_years ?? []).length ? loadStationHourly(d) : null,
    (d.meta.room30_years ?? []).length ? loadRoom30(d, since) : null,
  ]);
  return { station, r30, partial: isPartial(station) || isPartial(r30) };
});

interface Row {
  name: string;
  /** Address of the room's page, none for a module tied to no room. */
  href: string | null;
  color: string;
  /** The grouped bedrooms: what is said of them never names one. */
  group: boolean;
  summer: RoomSummer | NoSummer;
}
type Read = Row & { summer: RoomSummer };
const isRead = (r: Row): r is Read => !('unread' in r.summer);

/** The rooms shown, from the raw data: the grouped bedrooms are read one by one, then shown as one line. */
function rowsOf(d: Dataset, l: Loaded, s: Summer, outdoor: (day: string) => number | null): Row[] {
  const raw = rawDataset() ?? d;
  const links = rawLinks(raw);
  const since = minusYears(s.from);
  const st = raw.station;
  const sources = (room: string): Source[] => {
    const mod = links.get(room);
    return [...(mod ? [{ kind: 'station' as const, hours: stationHours(l.station, mod) }] : []), { kind: 'radiator' as const, hours: radiatorHours(l.r30?.get(room), since) }];
  };
  const linked = new Set(links.values());
  // heated modules tied to no room (the « Bureau » of a home without a radiator there)
  const free = st ? heatedModules(st.modules).filter((k) => !linked.has(k)) : [];
  const grouped = (k: string) => !!d.roomMap?.size && isBedroom(st!.modules[k].name);
  const alone = (k: string): Source[] => [{ kind: 'station', hours: stationHours(l.station, k) }];
  const rows = activeRooms()
    .filter((r) => r.category === 'heating')
    .map((r): Row => {
      const group = r.id === BEDROOMS_ID;
      const members = group ? [...[...(d.roomMap ?? [])].filter(([, g]) => g === r.id).map(([id]) => sources(id)), ...free.filter(grouped).map(alone)] : [sources(r.id)];
      return { name: r.name, href: `#${routeKey({ page: 'piece', room: r.id })}`, color: roomColor(r.id), group, summer: roomSummer(members, outdoor, s) };
    });
  for (const k of free) if (!grouped(k)) rows.push({ name: st!.modules[k].name, href: null, color: moduleColor(st!, k), group: false, summer: roomSummer([alone(k)], outdoor, s) });
  const total = (r: Row) => (isRead(r) ? r.summer.heat.day + r.summer.heat.night : -1);
  const max = (r: Row) => (isRead(r) ? (r.summer.heat.max?.t ?? 0) : 0);
  return rows.sort((a, b) => total(b) - total(a) || max(b) - max(a));
}

/** Outdoors at the end of the night: the outdoor module's own hours, else the lowest of the day (Open-Meteo). */
function outdoorOf(d: Dataset, l: Loaded, s: Summer): { at: (day: string) => number | null; from: 'station' | 'weather' } {
  const st = d.station;
  const key = st && Object.keys(st.modules).find((k) => isOutdoor(st.modules[k]) && l.station?.has(k));
  const hours = key ? stationHours(l.station, key) : null;
  if (hours && [...hours.keys()].some((h) => h.slice(0, 10) >= s.from && h.slice(0, 10) <= s.to)) return { at: (day) => dawn(hours, day), from: 'station' };
  return { at: (day) => d.weather?.get(day)?.[0] ?? null, from: 'weather' };
}

const h = (n: number) => `${nf0.format(n)}\u00a0h`;
const deg = (v: number) => `${fmt1(v)}\u00a0°C`;
const LIMITS = `${HOT_DAY}\u00a0°C le jour et ${HOT_NIGHT}\u00a0°C la nuit`;

const HOW = (from: 'station' | 'weather') => `<p class="hint">Une heure est comptée quand la pièce est <strong>au-dessus de ${HOT_DAY}\u00a0°C le jour</strong> (de ${DAY_FROM} h à ${DAY_TO} h) ou <strong>au-dessus de ${HOT_NIGHT}\u00a0°C la nuit</strong> (de ${DAY_TO} h à ${DAY_FROM} h). Ces repères viennent de la réglementation des logements neufs (RE2020) : la gêne y commence à 26\u00a0°C la nuit, et le jour entre 26 et 28\u00a0°C selon la chaleur des jours d’avant ; l’appli garde ${HOT_DAY}\u00a0°C, le haut de cette fourchette. Elle compte des heures : ce n’est pas le calcul de la RE2020, qui additionne des degrés sur un été de référence. Ce sont des repères de confort, pas un seuil de danger pour la santé.</p>
  <p class="hint">Été : du 1er juin au 15 septembre, les dates de la surveillance nationale des vagues de chaleur (celles de 2023).</p>
  <p class="hint">Un jour compte s’il a au moins ${READ_HOURS} heures relevées. Un jour sans relevé n’est <strong>jamais compté comme un jour frais</strong> : il manque, et le nombre de jours relevés le dit. Les deux étés sont comparés sur les seules dates relevées les deux années.</p>
  <p class="hint">Température : le module de la station lié à la pièce, sinon la sonde du radiateur, posée contre l’appareil ; quand une pièce a les deux, celui qui a relevé le plus de jours, sans jamais les mélanger. Des chambres regroupées sont lues ensemble, à la plus chaude de chaque heure ; une chambre relevée moins de la moitié des jours de la plus relevée est laissée de côté, cet été comme le précédent, et la page le dit.</p>
  <p class="hint">Écart en fin de nuit : la pièce moins dehors, ${from === 'station' ? `entre ${DAY_FROM - 2} h et ${DAY_FROM} h, d’après le module extérieur` : `entre ${DAY_FROM - 2} h et ${DAY_FROM} h dans la pièce, et la température la plus basse du jour dehors (Open-Meteo)`}, en moyenne sur les nuits relevées. Un grand écart veut dire que la fraîcheur de la nuit n’entre pas : ouvrir la nuit et fermer les volets le jour peut aider.</p>`;

/** The highest of these readings, with its room. */
const highest = (rows: Row[], of: (r: Row) => Peak | null): { r: Row; peak: Peak } | undefined =>
  rows
    .flatMap((r) => {
      const peak = of(r);
      return peak ? [{ r, peak }] : [];
    })
    .sort((a, b) => b.peak.t - a.peak.t)[0];
const at = (p: Peak) => `le ${esc(dayLong(p.at, false))} à ${Number(p.at.slice(11, 13))}\u00a0h`;

/**
 * What the first sentence leaves out: a bedroom left out of its group and hot for longer than any line,
 * else the highest reading not counted (of the rooms without a line, once a line was hot).
 */
function reserve(rows: Row[], read: Read[], hours: number): string {
  const aside = read.flatMap((r) => r.summer.aside ?? []).sort((a, b) => b.hours - a.hours)[0];
  if (aside && aside.hours > hours) return `, mais une chambre moins relevée a dépassé ces seuils <strong>${h(aside.hours)}</strong> sur ${aside.days > 1 ? `ses ${plural(aside.days, 'jour')}` : 'son seul jour'}`;
  const top = highest(hours ? rows.filter((r) => !isRead(r)) : rows, (r) => ('unread' in r.summer ? r.summer.hot : r.summer.heat.hot));
  return top ? `, mais <strong>${deg(top.peak.t)}</strong> relevés ${at(top.peak)} (${esc(top.r.name)}), ${top.r.group ? 'un relevé non compté' : 'jour incomplet'}` : '';
}

/** The first sentence: the room that was too hot the longest, or that none was, with what it leaves out. */
function verdict(rows: Row[], read: Read[]): string {
  const top = read[0];
  const { day, night } = top.summer.heat;
  const but = reserve(rows, read, day + night);
  if (!day && !night) return `<p id="summer-verdict">Aucune pièce relevée n’a dépassé ${LIMITS} sur les jours comptés${but}.</p>`;
  return `<p id="summer-verdict">Parmi les pièces comptées, la plus longtemps trop chaude : <strong>${esc(top.name)}</strong>, <strong>${h(day)}</strong> au-dessus de ${HOT_DAY}\u00a0°C le jour, <strong>${h(night)}</strong> au-dessus de ${HOT_NIGHT}\u00a0°C la nuit${but}.</p>`;
}

function comparison(read: Read[], s: Summer): string {
  const [y0, y1] = [`été ${s.year - 1}`, `été ${s.year}`];
  const title = `<h3 class="sub-title">Par rapport à l’${y0} <small class="muted">sur les mêmes jours relevés</small></h3>`;
  const rows = read.flatMap((r) => {
    const c = r.summer.compared;
    const other = r.summer.comparedKind ? ` (${r.summer.comparedKind === 'station' ? 'module de la station' : 'sonde du radiateur'})` : '';
    const [some, all] = [r.summer.comparedRooms, r.summer.kinds.length];
    const part = some < all ? ` (${plural(some, 'chambre')} sur les ${all} comptées)` : '';
    return c ? [[`${esc(r.name)}${other}${part}`, h(c.before.day), h(c.now.day), h(c.before.night), h(c.now.night), nf0.format(c.days)]] : [];
  });
  if (!rows.length) return `${title}<p class="hint" id="summer-no-comparison">Pas de comparaison : aucun jour assez relevé aux mêmes dates les deux étés.</p>`;
  const without = read.filter((r) => !r.summer.compared).map((r) => esc(r.name));
  return `${title}${table(['Pièce', `Jour, ${y0}`, `Jour, ${y1}`, `Nuit, ${y0}`, `Nuit, ${y1}`, 'Jours comparés'], rows, 1, { stack: true })}
    ${without.length ? `<p class="hint muted">Aucun jour assez relevé aux mêmes dates les deux étés : ${without.join(', ')}.</p>` : ''}`;
}

const section = (s: Summer, body: string) => `<section class="card" id="summer-card" aria-labelledby="summer-title">
  <div class="card-head"><h2 id="summer-title">Été ${s.year} <small class="muted">heures au-dessus de ${LIMITS}</small></h2><span class="card-period">${esc(rangeLabel(s.from, s.to))}</span></div>
  ${body}</section>`;

/** The rooms without a line, by reason; the household view passes « Chambres », never a bedroom. */
function unreadHtml(rows: Row[]): string {
  const names = (why: NoSummer['unread']) => rows.filter((r) => !isRead(r) && (r.summer as NoSummer).unread === why).map((r) => esc(r.name)).join(', ');
  const line = (id: string, text: string, list: string) => (list ? `<p class="hint muted" id="${id}">${text} : ${list}.</p>` : '');
  return (
    line('summer-silent', 'Sans relevé heure par heure cet été, donc ni chaudes ni fraîches', names('silent')) +
    line('summer-partial', 'Relevé seulement des jours trop incomplets pour être comptés', names('partial')) +
    line('summer-apart', 'Jamais relevées ensemble une journée entière, donc non comptées', names('apart'))
  );
}

/** No room has a line: the highest temperature read is said all the same. */
function highestHtml(rows: Row[]): string {
  const top = highest(rows, (r) => (r.summer as NoSummer).max);
  return top ? `<p id="summer-highest">La plus haute température relevée : <strong>${deg(top.peak.t)}</strong>, ${at(top.peak)} (${esc(top.r.name)}).</p>` : '';
}

/** Out of summer the page says so first; while it runs, up to which day it counts. */
const season = (s: Summer, any: boolean) =>
  s.running
    ? `<p class="hint" id="summer-season">Été en cours : relevés jusqu’au ${esc(dayLong(s.to))}.</p>`
    : alertHtml('info', any ? `L’été (du 1er juin au 15 septembre) n’est pas en cours : voici le dernier, l’été ${s.year}.` : `L’été (du 1er juin au 15 septembre) n’est pas en cours, et aucune pièce n’a de relevé heure par heure pour l’été ${s.year}. Cette page se remplira à partir du 1er juin.`, { id: 'summer-season' }, 'Hors été');

export function mountSummer(el: HTMLElement | null) {
  const d = ds;
  if (!el || !d) return;
  const s = summerOf(lastDay());
  const loaded = found.get(d, () => el.isConnected && mountSummer(el));
  if (!loaded) {
    el.innerHTML = html(section(s, found.status(d) === 'failed' ? statusLine('Relevés heure par heure indisponibles.') : waiting('des relevés heure par heure')));
    return;
  }
  const outdoor = outdoorOf(d, loaded, s);
  const rows = rowsOf(d, loaded, s, outdoor.at);
  const read = rows.filter(isRead);
  const lost = loaded.partial ? statusLine('Une partie des relevés n’a pas pu être lue : les chiffres sont incomplets.') : '';
  if (!read.length) {
    const some = rows.some((r) => (r.summer as NoSummer).unread !== 'silent');
    el.innerHTML = html(section(s, `${season(s, some)}${lost}${some ? highestHtml(rows) + unreadHtml(rows) : s.running ? '<p class="hint" id="summer-none">Aucune pièce n’a encore de relevé heure par heure cet été.</p>' : ''}${howDetails('Comment c’est compté', HOW(outdoor.from))}`));
    return;
  }
  const dates: string[] = [];
  for (let day = s.from; day <= s.to; day = addDays(day, 1)) dates.push(day);
  const hot = read.filter((r) => r.summer.heat.day + r.summer.heat.night > 0);
  const hotDays = dates.filter((day) => hot.some((r) => (r.summer.heat.days.get(day)?.day ?? 0) + (r.summer.heat.days.get(day)?.night ?? 0) > 0));
  const total = (r: Read, day: string) => {
    const c = r.summer.heat.days.get(day);
    return c ? c.day + c.night : null;
  };
  const name = (r: Row) => (r.href ? `<a href="${esc(r.href)}">${esc(r.name)}</a>` : esc(r.name));
  const partial = Math.max(...read.map((r) => r.summer.heat.partial.size));
  const absent = read.flatMap((r) => {
    const { silent, sparse, aside } = r.summer;
    return [
      ...(silent ? [`${esc(r.name)} : ${plural(silent, 'capteur')} sans jour assez relevé cet été, non compté${silent > 1 ? 's' : ''}.`] : []),
      ...(sparse ? [`${esc(r.name)} : ${plural(sparse, 'capteur')} relevé${sparse > 1 ? 's' : ''} bien moins de jours que les autres, ${sparse > 1 ? 'leurs' : 'ses'} heures ne sont pas comptées${aside ? ` (${sparse > 1 ? 'jusqu’à ' : ''}${h(aside.hours)} trop chaudes)` : ''}.`] : []),
    ];
  });
  const SOURCE = { station: 'station', radiator: 'radiateur' } as const;
  el.innerHTML = html(
    section(
      s,
      `${season(s, true)}${lost}
    ${countedNote(esc(`température de chaque heure, ${plural(dates.length, 'jour')} au plus, seuls les jours relevés`))}
    ${verdict(rows, read)}
    ${table(
      ['Pièce', `Jour, plus de ${HOT_DAY}\u00a0°C`, `Nuit, plus de ${HOT_NIGHT}\u00a0°C`, 'La plus haute', 'Écart avec dehors en fin de nuit', 'Jours relevés'],
      read.map((r) => {
        const { heat, gap, kinds } = r.summer;
        return [
          name(r),
          h(heat.day),
          h(heat.night),
          heat.max ? `${deg(heat.max.t)}, le ${esc(dayLong(heat.max.at, false))}` : '—',
          gap ? `${signed(gap.mean)}\u00a0°C` : '—',
          `${nf0.format(heat.days.size)} sur ${nf0.format(dates.length)} (${[...new Set(kinds.map((k) => SOURCE[k]))].join(' et ')})`,
        ];
      }),
      1,
      { stack: true },
    )}
    ${unreadHtml(rows)}
    ${absent.map((t) => `<p class="hint muted">${t}</p>`).join('')}
    ${partial ? `<p class="hint muted">Jours trop incomplets${read.some((r) => r.group) ? ', ou sans toutes les chambres,' : ''} pour être comptés : jusqu’à ${nf0.format(partial)} par pièce.</p>` : ''}
    ${
      hot.length
        ? `<h3 class="sub-title">Heures trop chaudes, jour par jour <small class="muted">jour et nuit ensemble</small></h3>
    <div class="chart" id="summer-chart" role="img" aria-label="Heures trop chaudes par jour, été ${s.year}"></div>
    ${tableToggle(
      table(
        ['Jour', ...hot.map((r) => r.name)],
        hotDays.map((day) => [esc(dayLong(day)), ...hot.map((r) => (total(r, day) !== null ? h(total(r, day)!) : r.summer.heat.partial.has(day) ? 'pas compté' : 'pas de relevé'))]),
      ),
    )}`
        : ''
    }
    ${comparison(read, s)}
    ${howDetails('Comment c’est compté', HOW(outdoor.from))}`,
    ),
  );
  const chart = document.getElementById('summer-chart');
  if (chart)
    lineChart(chart, {
      labels: dates.map((day) => dayLong(day, false)),
      series: hot.map((r) => ({ name: r.name, color: r.color, data: dates.map((day) => total(r, day)) })),
      price: null,
      unit: 'h',
      min: 0,
      max: 24,
      period: rangeLabel(s.from, s.to),
    });
}
