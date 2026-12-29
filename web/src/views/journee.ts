// #771 « Ma journée » (proposed name, to be confirmed): one day of electricity on one screen — the
// Linky total and its split, each radiator under its name and their subtotal, the water heater,
// each Meross and Shelly plug, and the rest the meter counts that no device measures — in kWh and
// €, then the half-hour curve of the day split as « Une journée » splits it (views/linky.ts).
// Loaded on demand (import(), AGENTS.md § 8). The figures are pure and tested (journee.ts
// `daySplit`, on `breakdown`, `appliances` and `plugsFrom`: no new sum, AGENTS.md § 5).
// A source without a reading that day says « non mesuré », never 0 (A22).
import { addDays, rawRecords } from '../aggregate';
import { activeRooms, datasetDoc, ds } from '../app';
import { type Plug, plugsFrom } from '../breakdown';
import { readShellyPrefs } from '../shelly-prefs';
import { countedNote, legend, statusLine, waiting } from '../components';
import { type Dataset, loadMeross } from '../data';
import { withUnit } from '../glossary';
import { DAY_TOLERANCE_KWH, type DaySource, type DaySplit, daySplit } from '../journee';
import { lazyCard } from '../lazy';
import { roomNameShown, stoppedNotes } from './offline-rooms';
import { afterPress } from '../settle';
import { html } from '../trusted';
import { UNMEASURED, UNMEASURED_CELL, esc, firstDay, flatPriceAt, fmtKwh, lastDay, longDate } from '../ui';
import { icon } from '../icons';

// the Meross plugs, only with the collector's flag (no request at all for the other homes)
const doc = datasetDoc((d: Dataset) => loadMeross(d).catch(() => null));
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = (v: number) => withUnit(nf2.format(v), '€');
const hasCurve = () => !!((ds!.meta as { linky_curve_years?: number[] }).linky_curve_years ?? []).length;
const WHY = { absent: 'aucun relevé ce jour-là', estimated: 'jour reconstitué d’un total mensuel, non mesuré' } as const;

/** The page « #journee-2026-12-01 » (« #journee »: the last day of the data). */
export function renderDay(view: HTMLElement, day: string = lastDay()) {
  const first = firstDay();
  const last = lastDay();
  const prev = addDays(day, -1);
  const next = addDays(day, 1);
  const nav = (d: string, label: string, rel: string, ok: boolean) =>
    ok
      ? `<a class="btn secondary" href="#journee-${d}" rel="${rel}" data-day-nav="${rel}">${label}</a>`
      : `<span class="btn secondary" aria-disabled="true" data-day-nav="${rel}">${label}</span>`;
  view.innerHTML = html(`<div class="actions day-nav" role="group" aria-label="Jour affiché">
      ${nav(prev, `${icon('back', 'inline')} Jour précédent`, 'prev', prev >= first)}
      <label class="select"><span class="sr-only">Jour affiché</span><input type="date" id="day-pick" value="${esc(day)}" min="${esc(first)}" max="${esc(last)}"></label>
      ${nav(next, `Jour suivant ${icon('next', 'inline')}`, 'next', next <= last)}
    </div>
    <section class="card" id="day-split-card" aria-labelledby="day-split-title"><div class="card-head"><h2 id="day-split-title">${esc(longDate(day))}</h2></div>
      <div id="day-split">${waiting('du jour')}</div>
    </section>
    ${hasCurve() ? '<div id="day-curve-zone"></div>' : ''}`);
  const pick = view.querySelector<HTMLInputElement>('#day-pick')!;
  // #981: typed, the date changes at every digit: it opens its day on Enter or once the field is
  // left; chosen in the calendar, at once
  let typing = false;
  const at = location.hash;
  const usable = () => !!pick.value && pick.checkValidity();
  const open = () => {
    typing = false;
    if (usable() && pick.value !== day) location.hash = `#journee-${pick.value}`;
  };
  pick.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (usable()) open();
      else pick.reportValidity(); // the browser says the bound
    } else if (e.key === 'Escape') {
      pick.value = day;
      typing = false;
    } else if (e.altKey || e.key === 'F4' || e.key === ' ') typing = false; // the calendar opens
    else if (/^\d$|^Arrow|^Backspace$|^Delete$/.test(e.key)) typing = true;
  });
  pick.addEventListener('pointerdown', () => (typing = false));
  pick.addEventListener('change', () => typing || open());
  // left by Tab, or by a press elsewhere, which acts first: a link followed, or the Back of the
  // browser (which takes the field away), wins over the date typed
  pick.addEventListener('blur', () =>
    afterPress(() => {
      if (!pick.isConnected || location.hash !== at) return;
      if (usable()) open();
      else pick.value = day; // never a date the screen does not show
    }),
  );
  fillSplit(view, day);
  const zone = view.querySelector<HTMLElement>('#day-curve-zone');
  if (zone) void lazyCard(() => import('./linky'), (m) => zone.isConnected && m.renderDayCurve(zone, day), { zone, what: 'Courbe de la journée' });
}

/** The split of `day` for the rooms shown; a room switched off on purpose says what Pièces says (offlineText). */
export function splitOf(day: string, plugs: Plug[] = [], silent: string[] = []): DaySplit {
  const d = ds!;
  const read = new Set((d.roomMap ? rawRecords(d.records) : []).map((r) => r.room));
  const grouped = d.roomMap && { roomMap: new Map([...d.roomMap].filter(([id]) => read.has(id))), nameOf: roomNameShown() };
  return daySplit({ day, linky: d.linky, records: d.records, rooms: activeRooms(), estimated: d.estimated, plugs, silent, stopped: stoppedNotes(day), grouped });
}

function fillSplit(view: HTMLElement, day: string) {
  const box = view.querySelector<HTMLElement>('#day-split');
  if (!box) return;
  let meross = null;
  if (ds!.meta.has_meross) {
    const v = doc.get(ds, () => box.isConnected && fillSplit(view, day));
    if (v === undefined && doc.status(ds) !== 'failed') return; // still loading: redrawn once read
    meross = v ?? null;
  }
  const { plugs, silent } = plugsFrom({ shelly: ds!.shelly, meross }, readShellyPrefs(ds!.source));
  const s = splitOf(day, plugs, silent);
  const failed = !!ds!.meta.has_meross && meross === null;
  box.innerHTML = html(splitHtml(s, flatPriceAt(day), failed));
}

const BRAND = { shelly: 'prise Shelly', meross: 'prise Meross' } as const;

/** One row: the name and what it is (wrapping), then the energy with its cost under it (never pushed off screen). */
function row(name: string, what: string, kwh: number | null, price: number | null, why?: DaySource['why'], cls = '', note?: string): string {
  const sub = why ? `${what}, ${why === 'stopped' ? note : WHY[why]}` : what;
  const value = kwh === null ? UNMEASURED_CELL : `${esc(fmtKwh(kwh))}${price !== null ? `<br><small class="muted">${esc(eur(kwh * price))}</small>` : ''}`;
  return `<tr${cls ? ` class="${cls}"` : ''}><td>${esc(name)} <small class="muted">${esc(sub)}</small></td><td class="num">${value}</td></tr>`;
}

/** #1183: « 1 chambre sur 2 non mesurée ce jour-là ». */
const partText = ({ missing, of }: { missing: number; of: number }) => `${missing} chambre${missing > 1 ? 's' : ''} sur ${of} ${UNMEASURED}e${missing > 1 ? 's' : ''} ce jour-là`;

export function splitHtml(s: DaySplit, price: number | null, merossFailed: boolean): string {
  const rows: string[] = [];
  rows.push(row('Compteur Linky', 'tout le logement', s.linky, price, s.linky === null ? 'absent' : undefined));
  for (const r of s.radiators) rows.push(row(r.name, r.partial ? `radiateurs, ${partText(r.partial)}` : 'radiateur', r.kwh, price, r.why, '', r.note));
  if (s.radiators.length > 1) {
    // « Chambres » measured in part counts its bedrooms, as in the detail
    const of = s.radiators.reduce((n, r) => n + (r.partial?.of ?? 1), 0);
    const missing = s.radiators.reduce((n, r) => n + (r.partial?.missing ?? (r.kwh === null ? 1 : 0)), 0);
    rows.push(row('Radiateurs', missing ? `sous-total des ${of - missing} mesurés sur ${of}` : 'sous-total', s.radiators.every((r) => r.kwh === null) ? null : s.heating, price, undefined, 'subtotal'));
  }
  for (const w of s.water) rows.push(row(w.name, 'chauffe-eau', w.kwh, price, w.why, '', w.note));
  for (const p of s.plugs) rows.push(row(p.name, p.brand ? BRAND[p.brand] : 'prise', p.kwh, price, p.why));
  const restWhat = s.unmeasured.length ? `le reste du compteur, dont ${s.unmeasured.join(', ')} (${UNMEASURED})` : 'le reste du compteur : éclairage, cuisson, box…';
  rows.push(row('Reste non mesuré', restWhat, s.rest, price, s.linky === null ? 'absent' : undefined));
  const gap = s.over > DAY_TOLERANCE_KWH;
  const parts: [string, number, string][] = [
    ['Chauffage', s.heating, '--usage-heating'],
    ['Eau chaude', s.waterKwh, '--usage-water'],
    ['Prises', s.plugsKwh, '--usage-standby'],
    ['Reste', s.rest ?? 0, '--usage-other'],
  ];
  const sum = parts.reduce((t, [, v]) => t + v, 0);
  const shown = parts.filter(([, v]) => v > 0);
  const bar =
    s.linky !== null && sum > 0
      ? `<div class="share" id="day-share" role="img" aria-label="${esc(shown.map(([n, v]) => `${n} ${fmtKwh(v)}`).join(', '))}">${shown
          .map(([, v, c]) => `<span style="flex:${Math.round((v / sum) * 1000)};background:var(${c})"></span>`)
          .join('')}</div>${legend(shown.map(([n, v, c]) => ({ label: `${n} ${fmtKwh(v)}`, color: c })))}`
      : '';
  const total =
    s.linky !== null
      ? `<p class="meter-total" id="day-total"><strong class="num">${esc(fmtKwh(s.linky))}</strong>${price !== null ? ` <span class="muted">≈ ${esc(eur(s.linky * price))}</span>` : ''} relevés par le compteur ce jour-là.</p>`
      : `<p class="hint" id="day-total">Compteur Linky : <strong>${UNMEASURED}</strong> ce jour-là. Les appareils mesurés sont listés ; le total et le reste ne peuvent pas être établis.</p>`;
  const over = gap
    ? `<p class="hint" id="day-gap"><strong>Écart</strong> : les appareils mesurent ${esc(fmtKwh(s.over))} de plus que le compteur ce jour-là, le reste est donc compté à 0. Les sources ne se recoupent pas : les radiateurs et le chauffe-eau (Intuis) et les prises comptent leur journée chacun de leur côté, et un relevé peut être corrigé ou complété le lendemain.</p>`
    : '';
  const head = `<thead><tr><th>Poste</th><th class="num">Énergie${price !== null ? '<br><small>coût</small>' : ''}</th></tr></thead>`;
  return `${total}${bar}<table class="day-table">${head}<tbody>${rows.join('')}</tbody></table>${over}
    ${merossFailed ? statusLine(navigator.onLine ? 'Prises Meross indisponibles : le fichier n’a pas pu être lu.' : 'Prises Meross : disponibles au prochain accès réseau.') : ''}
    ${countedNote(
      `le compteur Linky, les radiateurs et le chauffe-eau (relevé Intuis du jour) et les prises Meross et Shelly (un total par jour terminé). Un poste sans relevé ce jour-là est « ${UNMEASURED} », jamais compté 0 : il reste dans le reste du compteur. ${
        price !== null ? 'Coût : chaque kWh au prix du jour (16 h en heures pleines, 8 h en heures creuses), abonnement non compris.' : 'Coût : aucun prix renseigné (Paramètres → Contrat et prix).'
      }`,
    )}`;
}
