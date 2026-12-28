// #318 / #336: État des données, the quality report (lazy module). Answers « a-t-on bien les
// données ? », « est-ce normal qu'il manque des jours en 2023 ? », « quelle qualité en 2024 ? »:
// year by year, then source by source (% of days covered, gaps with their probable cause and
// what can be recovered). Computed here from the decrypted documents (data-quality.ts).
import { ds, rawDataset } from '../app';
import { list, pendingText, statusLine, tile } from '../components';
import { loadCurve, loadRoom30, loadRoomState } from '../data';
import {
  type FineInput,
  type Gap,
  LEVEL_LABEL,
  LEVEL_TONE,
  type QualityInput,
  type QualityReport,
  type SourceQuality,
  catchUpOf,
  covered,
  coverLevel,
  curveParts,
  fineSource,
  gapPeriod,
  gapTreatment,
  monthNote,
  monthStatus,
  qualityReport,
  seenParts,
  sourceVerdict,
  yearVerdicts,
} from '../data-quality';
import { offlineDays, offlineModules, restarts, setupDates, splitStopped } from '../devices';
import { MONTHS_LONG, dayShort, plural, withUnit } from '../glossary';
import { suspectDays } from '../reconstitute';
import { html } from '../trusted';
import { lazyCard } from '../lazy';
import { esc } from '../ui';
import { tagClass } from '../tag';
import { stoppedRooms } from './offline-rooms';
import { currentPanel } from './panel-state';
import { cutRooms } from '../panel';
import { incidentsCard } from './incidents';
import { cutCausesOf } from '../incidents';
import { SOURCE_NAME } from '../pages';

const pct = (v: number | null) => (v === null ? '—' : withUnit(String(Math.floor(v * 100)), '%'));

function input(): QualityInput {
  const d = rawDataset() ?? ds!;
  const doc = d.devices;
  const rooms = d.meta.rooms.filter((r) => r.category !== 'ignore');
  const active = new Set(rooms.map((r) => r.id));
  const records = d.records.filter((r) => active.has(r.room));
  const suspects = d.weather ? suspectDays(records, { weather: d.weather, linky: d.linky, estimated: d.estimated }).map((s) => s.day) : [];
  const cut = cutRooms(currentPanel(), d.meta.rooms);
  return {
    last: d.meta.last_day ?? '',
    rooms,
    records,
    estimated: d.estimated,
    linky: d.linky,
    station: d.station,
    devices: {
      offline: offlineDays(doc),
      offlineNow: splitStopped(offlineModules(doc), stoppedRooms(), d.meta.last_day ?? '').off.filter((m) => !cut.has(m.room ?? '')),
      cut,
      boots: restarts(doc).map((b) => b.slice(0, 10)),
      waterSetup: setupDates(doc)
        .filter((s) => s.type === 'NMW')
        .map((s) => s.day),
      cuts: cutCausesOf(doc, d.meta.home.timezone), // #394: power and Internet cuts explain a gap
      failures: doc?.failures, // nights a collection failed: « collecte en échec »
    },
    suspects,
    catchUp: catchUpOf(d.meta.catch_up), // #569: what the catch-up asked in vain is said lost
    // #346: radiators switched off on purpose (⚙ Mon logement): no data expected, not missing
    stopped: stoppedRooms().map((x) => ({
      room: x.room,
      from: x.from,
      text: `${x.reason === 'retires' ? 'radiateurs retirés' : 'radiateur arrêté volontairement'} depuis le ${dayShort(x.from, true)}${x.label ? ` (${x.label})` : ''}`,
    })),
  };
}

let cache: { key: unknown; stopped: string; report: QualityReport; input: QualityInput } | null = null;
function report() {
  const d = rawDataset() ?? ds!;
  const key = JSON.stringify([stoppedRooms(), currentPanel()]);
  if (cache?.key !== d || cache.stopped !== key) {
    const i = input();
    cache = { key: d, stopped: key, report: qualityReport(i), input: i };
  }
  return cache;
}

/**
 * #387: the verdict of each source first (one line, its worst year named), the detail by year
 * and the gaps folded under it, then « Année par année » folded too, drawn in #etat-bilan.
 */
export function mountEtat(el: HTMLElement | null) {
  if (!el || !ds) return;
  const { report: r, input: i } = report();
  const m = monthStatus(i);
  const month = MONTHS_LONG[Number(i.last.slice(5, 7)) - 1];
  const verdicts = yearVerdicts(r);
  const toCheck = verdicts.filter((v) => v.level !== 'good').map((v) => `${v.year} ${LEVEL_LABEL[v.level]}`);
  el.innerHTML = html`<section class="kpis kpis-one">
      ${tile({
        label: `Radiateurs en ${month}, au ${dayShort(i.last)}`,
        value: `${m.ok + m.estimated} / ${m.expected} jours`,
        sub: esc(monthNote(m)),
      })}
    </section>
    <section class="card" id="quality-sources" aria-labelledby="qs-title">
      <div class="card-head"><h2 id="qs-title">Source par source</h2></div>
      <p class="card-sub">Part des jours couverts depuis le premier relevé de chaque source${r.sources[0]?.first ? ` (le ${esc(dayShort(r.sources[0].first, true))} pour les radiateurs)` : ''}. Touchez une source pour le détail par année et ses trous.</p>
      ${r.sources.map(sourceBlock).join('')}
      <div id="quality-fine">${statusLine(pendingText('Relevés à la demi-heure et à l’heure'))}</div>
    </section>
    <details class="card fold" id="quality-years">
      <summary><h2>Année par année</h2> <span class="fold-sub">${esc(`${plural(verdicts.length, 'année')}${toCheck.length ? ` · ${toCheck.join(', ')}` : ', toutes de bonne qualité'}`)}</span></summary>
      <p class="card-sub">Jours où toutes les pièces ont une valeur (mesurée ou estimée depuis le total du mois), et ce qui explique les manques.</p>
      ${verdicts
        .map(
          (v) => `<div class="year-verdict ${v.level}"><h3>${v.year} <span class="${tagClass(LEVEL_TONE[v.level])}">qualité ${LEVEL_LABEL[v.level]}</span></h3>
        <p>${esc(v.headline)}.</p>${v.counts ? `<p class="hint muted">${esc(v.counts)}</p>` : ''}${v.reasons.length ? `<ul>${v.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${v.answer ? `<p class="hint${v.reasons.length ? '' : ' muted'}">${esc(v.answer)}</p>` : ''}</div>`,
        )
        .join('')}
      <div id="audit-card"><details class="fold"><summary><h3>Audit détaillé des données</h3> ${statusLine(pendingText(), 'fold-sub', 'span')}</summary></details></div>
    </details>
    ${incidentsCard(rawDataset() ?? ds!, stoppedRooms(), SOURCE_NAME, cutRooms(currentPanel(), (rawDataset() ?? ds!).meta.rooms))}`;
  el.removeAttribute('aria-busy'); // #579: the report (pages.ts #etat-bilan) is drawn; its late parts say their own wait
  void fine(i);
  // #532: the detailed audit (a report made by the workflow Diagnostic), loaded on demand, folded inside
  // « Année par année » (État des données holds in 4 screens, #387: no height of its own while closed)
  void lazyCard(() => import('./audit'), (m) => m.mountAudit(document.getElementById('audit-card')), { zone: 'audit-card', what: 'Audit détaillé' });
}

const LEVEL_TOKEN = { good: '--state-good', fair: '--state-warn', poor: '--state-bad' } as const;

/** One source: its verdict line (summary), then the years and the gaps (folded, #387). */
function sourceBlock(s: SourceQuality): string {
  const v = sourceVerdict(s);
  const shown = s.gaps.slice(0, 8);
  const more = s.gaps.length - shown.length;
  return `<details class="source-quality" data-source="${s.id}" data-level="${v.level}">
    <summary><span class="swatch dot" aria-hidden="true"></span><span class="sq-text"><strong>${esc(s.label)}</strong> <span class="sq-verdict">${esc(v.text)}</span></span><b class="sq-pct">${pct(v.overall)}</b></summary>
    ${list(
      [...s.years].reverse().map((y) => {
        const c = covered(y);
        const parts = [`${y.full} complets`, y.estimated ? `${y.estimated} estimés` : '', y.partial ? `${y.partial} partiels` : '', y.missing ? `${y.missing} manquants` : ''].filter(Boolean);
        return { title: String(y.year), sub: `${parts.join(', ')} sur ${y.expected} jours`, value: pct(c), share: (c ?? 0) * 100, color: LEVEL_TOKEN[coverLevel(c)], state: true };
      }),
      `${s.label} : jours couverts par année`,
    )}
    ${shown.length ? `<ul class="gaps">${shown.map((g) => gapItem(g, s.id)).join('')}</ul>` : '<p class="hint muted">Aucun trou de 3 jours ou plus.</p>'}
    ${more > 0 ? `<p class="hint muted">Et ${more} autre${more > 1 ? 's trous plus courts' : ' trou plus court'}.</p>` : ''}
    ${s.scattered ? `<p class="hint muted">${plural(s.scattered, 'jour')} isolé${s.scattered > 1 ? 's' : ''} sans valeur (1 ou 2 jours de suite).</p>` : ''}
    ${s.notes.map((n) => `<p class="hint muted">${esc(n)}</p>`).join('')}
  </details>`;
}

function gapItem(g: Gap, id: SourceQuality['id']): string {
  const what = g.kind === 'zero' ? `0 kWh pendant ${g.days} jours` : `${g.ongoing ? 'Muet depuis' : 'Trou de'} ${g.days} jour${g.days > 1 ? 's' : ''}`;
  return `<li><p><strong>${esc(what)}</strong>, ${esc(g.who)}, ${esc(gapPeriod(g))}.</p>
    <p>Cause probable : ${esc(g.cause)}.${g.link ? ` <a href="${esc(g.link)}">Voir l’état des appareils</a>` : ''}</p>
    <p class="muted">Récupérable ? ${esc(g.recover)}</p>
    <p class="muted">Dans l’appli : ${esc(gapTreatment(id, g))}</p></li>`;
}

/** The half-hour and hourly sources, loaded on demand (several documents). */
async function fine(i: QualityInput) {
  const d = ds!;
  const raw = rawDataset() ?? d;
  const heating = report().report.sources.find((s) => s.id === 'heating');
  const rooms = i.rooms.map((r) => ({ id: r.id, name: r.name }));
  const tasks: Promise<SourceQuality | null>[] = [];
  if ((raw.meta.room30_years ?? []).length) {
    tasks.push(
      loadRoom30(raw).then((r30): SourceQuality | null => {
        const parts: FineInput['parts'] = [...r30].filter(([id]) => rooms.some((r) => r.id === id)).map(([id, dd]) => ({ name: id, days: new Set(dd.keys()) }));
        const last = parts.flatMap((p) => [...p.days]).reduce((a, b) => (b > a ? b : a), '');
        return fineSource('room30', { parts, last }, heating?.first ?? null, rooms);
      }),
    );
  }
  tasks.push(loadCurve(raw).then((c) => (c.size ? fineSource('linky30', curveParts(c), null, [], undefined, i.catchUp) : null)));
  if (raw.meta.has_roomstate) tasks.push(loadRoomState(raw).then((rs) => (rs?.seen ? fineSource('roomstate', seenParts(rs.seen), null, [], i.devices?.cuts) : null)));
  const results = await Promise.allSettled(tasks);
  const zone = document.getElementById('quality-fine');
  if (!zone || ds !== d) return;
  const ok = results.flatMap((x) => (x.status === 'fulfilled' && x.value ? [x.value] : []));
  const failed = results.some((x) => x.status === 'rejected');
  zone.innerHTML = html(
    `${ok.map(sourceBlock).join('')}${failed ? statusLine('Une partie des relevés fins n’a pas pu être chargée (hors connexion ?).') : ''}${
      !ok.length && !failed ? '<p class="hint muted">Pas de relevé à la demi-heure ni à l’heure pour l’instant.</p>' : ''
    }`,
  );
}
