// #337: « Expliquer un mois » (Outils, and the link under the verdict of Accueil): why a month
// cost more or less than the same month a year earlier. One sentence first, then the parts of
// the change drawn from 0 (no zoomed axis), the rooms, the rooms offline (#346), and how it is
// computed. Loaded on demand (pages.ts); the computations are in explain.ts.
import { pctChange } from '../aggregate';
import { ds, rawDataset } from '../app';
import { alert, howDetails, list, countedText } from '../components';
import { type Explanation, STEP_LABEL, type Step, explainMonth, explainWood, explainSentence, explainableMonths, kwhSigned, skippedDays, stepNote } from '../explain';
import { dayShort, monthLong, monthShort, ofMonth, ofMonthShort, rangeLabel, signedPct } from '../glossary';
import { offlineText } from '../room-offline';
import { routeKey } from '../router';
import { html } from '../trusted';
import { avgPrice, costAvailable, esc, fmtKwh, lastDay, offCol, priceAt, roomColor, table, tableToggle, useTrve } from '../ui';
import { priceChange, priceSentence } from '../price-change';
import { offlineInfo, roomNameShown, stoppedIds } from './offline-rooms';
import { stoveName, woodDays, woodSettings } from './wood-state';
import { woodSpread } from '../wood';
import { cutDays } from './quality';
import { meterEnergy } from './bill-state';
import { GEAR, icon } from '../icons';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The month asked (address), else the last one that can be explained. */
function pick(months: string[], asked?: string): string | null {
  if (asked && months.includes(asked)) return asked;
  return months[0] ?? null;
}

export function renderExplain(view: HTMLElement, asked?: string) {
  const d = ds!;
  const last = lastDay();
  const months = explainableMonths(d.records, last);
  const month = pick(months, asked);
  if (!month) {
    view.innerHTML = html`<section class="card"><p class="hint">Il faut un an de données pour comparer un mois au même mois de l’an dernier.</p></section>`;
    return;
  }
  const off = offlineInfo();
  // #1183: explained on the raw rooms, whatever is displayed; only the result is grouped
  const raw = rawDataset() ?? d;
  const read = new Set(raw.records.map((r) => r.room));
  const e = explainMonth({
    month,
    last,
    records: raw.records,
    rooms: raw.meta.rooms.filter((r) => read.has(r.id)),
    weather: d.weather,
    linky: d.linky,
    temps: raw.temps,
    runs: off.raw.runs,
    estimate: off.raw.estimate,
    lost: off.lost,
    cuts: cutDays(),
    stopped: stoppedIds(),
    shown: { roomMap: d.roomMap, nameOf: roomNameShown() },
  });
  const select = `<label class="select"><span>Mois expliqué</span> <select data-explain-month>${months
    .map((m) => `<option value="${m}"${m === month ? ' selected' : ''}>${esc(cap(monthLong(m)))}</option>`)
    .join('')}</select></label>`;
  if (!e) {
    view.innerHTML = html(`<div class="periodbar">${select}</div><section class="card"><p class="hint">Rien à comparer : trop peu de jours relevés à la fois ce mois-là et un an plus tôt, ou aucune consommation un an plus tôt.</p></section>`);
    return;
  }
  const price = costAvailable() ? avgPrice(d.records) : null;
  // #999: the price of the kWh, on the days and the kWh counted
  const skip = skippedDays(e);
  // the whole home: as the bill prices the meter (views/bill-state.ts), one amount for one question
  const [eurNow, eurThen] = e.basis === 'linky' && useTrve() ? [meterEnergy(e.from, e.to, skip), meterEnergy(e.from, e.to, skip, true)] : [null, null];
  const meter = e.basis === 'linky';
  const change = meter ? (eurNow !== null && eurThen ? { eur: eurNow - eurThen, pct: (100 * (eurNow - eurThen)) / eurThen } : null) : useTrve() ? priceChange(d.records.filter((r) => !skip.has(r.day)), e.from, e.to, d.tariffs, priceAt, offCol()) : null;
  const priceSaid = priceSentence(change);
  // #423: the wood on the same days as the electricity (the cuts left out of both)
  const w = woodSettings().purchases.length ? explainWood(woodDays(), e) : null;
  const wood = w && (w.now.kwh >= 1 || w.ref.kwh >= 1) ? w : null;
  const counted = countedText(`${e.basis === 'linky' ? 'tout le logement (compteur Linky)' : `radiateurs et chauffe-eau (sans compteur Linky)${e.unmeasured ? `, ${e.unmeasured}` : ''}`}, ${rangeLabel(e.from, e.to)}, comparé aux mêmes jours ${ofMonth(e.refFrom.slice(0, 7))}${cutScope(e, !!wood)}`);
  const up = e.delta >= 0;
  const head = Math.abs(e.pct) < 3 ? 'Comme l’an dernier' : `${kwhSigned(e.delta)} vs ${monthShort(e.refFrom)}`;
  view.innerHTML = html(`<div class="periodbar">${select}<p class="scope" aria-live="polite">${esc(counted)}</p></div>
  <section class="verdict verdict-${Math.abs(e.pct) < 3 ? 'normal' : up ? 'high' : 'low'}" aria-labelledby="explain-title">
    <span class="verdict-icon" aria-hidden="true">${icon(Math.abs(e.pct) < 3 ? 'equal' : up ? 'up' : 'down', 'inline')}</span>
    <div><h2 class="verdict-title" id="explain-title">${esc(cap(monthLong(month)))} : ${esc(head)}</h2>
    <p class="verdict-sub" id="explain-sentence">${esc(explainSentence(e, price))}</p>${priceSaid ? `<p class="verdict-sub" id="explain-price">${esc(priceSaid)}</p>` : ''}</div>
  </section>
  ${offlineBlock(e)}${stoppedBlock(e)}
  <section class="card" id="explain-steps" aria-labelledby="explain-steps-title">
    <div class="card-head"><h2 id="explain-steps-title">D’où vient l’écart</h2><span class="sub muted">kWh, ${esc(ofMonthShort(e.refFrom))} à ${esc(monthShort(e.from))}</span></div>
    <p class="card-sub">Chaque barre part de 0 : à droite ce qui a fait monter la consommation, à gauche ce qui l’a fait baisser. Les barres s’additionnent : ${esc(fmtKwh(e.ref))} ${esc(kwhSigned(e.delta).replace(/^([+−])/, '$1 '))} = ${esc(fmtKwh(e.now))}${Math.round(e.now) - Math.round(e.ref) === Math.round(e.delta) ? '' : ' (aux arrondis près)'}.</p>
    ${cascade(e)}
    ${list(e.steps.map((s) => stepRow(e, s)), 'Écart par cause')}
    ${tableToggle(
      table(
        ['Cause', 'kWh', ...(price ? ['≈ €'] : [])],
        [
          [esc(monthShort(e.refFrom)), Math.round(e.ref), ...(price ? [Math.round(e.ref * price)] : [])],
          ...e.steps.map((s) => [esc(s.label + (s.estimated ? ' (estimée)' : '')), esc(kwhSigned(s.kwh).replace(' kWh', '')), ...(price ? [esc(kwhSigned(s.kwh * price).replace(' kWh', ''))] : [])]),
          [esc(monthShort(e.from)), Math.round(e.now), ...(price ? [Math.round(e.now * price)] : [])],
        ],
      ),
    )}
  </section>
  ${wood ? woodCard(e, wood, price) : ''}
  ${roomsCard(e)}
  <section class="card"><div class="card-head"><h2>Comment c’est calculé</h2></div>
    ${howDetails('Le détail des parts', howText(e))}
    <p class="hint muted">Pour un autre mois : la liste ci-dessus. Pour le détail jour par jour : <a class="link" href="#historique">Historique</a>.</p>
  </section>`);
}

/**
 * #394: « , sans le 14 oct. (coupure de courant), retiré des deux mois » — the days left out of both
 * periods; « , bois du poêle compris » when the wood card is shown (#423: its wood skips them too).
 */
export function cutScope(e: Explanation, wood = false): string {
  if (!e.cuts.length) return '';
  const what = (c: Explanation['cuts'][number]) =>
    `le ${dayShort(c.day)} (coupure ${c.kind === 'power' ? 'de courant' : 'Internet'}${c.on === 'ref' ? ` en ${c.ref.slice(0, 4)}` : ''})`;
  const lost = e.cuts.filter((c) => c.kind === 'lost').length;
  const list = [...e.cuts.filter((c) => c.kind !== 'lost').map(what), ...(lost ? [lost > 1 ? `les ${lost} jours où un relevé manque` : 'le jour où un relevé manque'] : [])];
  const joined = list.length > 1 ? `${list.slice(0, -1).join(', ')} ni ${list[list.length - 1]}` : list[0];
  return `, sans ${joined} : ${e.cuts.length > 1 ? 'jours retirés' : 'jour retiré'} des deux mois${wood ? ', bois du poêle compris' : ''}`;
}

/** Short name of a part on the chart (the full one, with its note, is in the list under it). */
export function shortLabel(e: Explanation, s: Step): string {
  if (s.key === 'mode') return e.stopped.every((x) => x.stop.reason === 'poele') ? 'Poêle' : e.stopped.every((x) => x.stop.reason === 'retires') ? 'Retrait' : 'Arrêts';
  if (s.key === 'horsligne' && s.label !== STEP_LABEL.horsligne) return 'Au tableau';
  return ({ meteo: 'Météo', consignes: 'Consignes', pieces: 'Pièces', horsligne: 'Hors ligne', eau: 'Eau chaude', autres: 'Autres' } as const)[s.key];
}

/**
 * #337 « D'où vient l'écart » at 360 px (finitions): one row per part, three columns — short name,
 * the bar from a 0 line shared by all rows, the signed value — so that no text can ride over
 * another, whatever the length of a bar or the size of the text. Plain HTML (no chart library).
 */
function cascade(e: Explanation): string {
  const up = Math.max(0, ...e.steps.map((s) => s.kwh));
  const down = Math.max(0, ...e.steps.map((s) => -s.kwh));
  const span = up + down || 1;
  const zero = (down / span) * 100;
  const pct = (v: number) => `${Math.round(v * 10) / 10}%`;
  const label = `Écart par cause, en kWh. de ${fmtKwh(e.ref)} (${monthShort(e.refFrom)}) à ${fmtKwh(e.now)} (${monthShort(e.from)}) ; ${e.steps
    .map((s) => `${shortLabel(e, s)} ${kwhSigned(s.kwh)}`)
    .join(', ')}.`;
  return `<p class="cascade-ends"><span>${esc(monthShort(e.refFrom))} : <b>${esc(fmtKwh(e.ref))}</b></span> <span aria-hidden="true">→</span> <span>${esc(monthShort(e.from))} : <b>${esc(fmtKwh(e.now))}</b> (${esc(signedPct(e.pct))})</span></p>
  <div class="cascade" id="explain-chart" role="img" aria-label="${esc(label)}" style="--zero:${pct(zero)}">${e.steps
    .map((s) => {
      const w = (Math.abs(s.kwh) / span) * 100;
      const left = s.kwh >= 0 ? zero : zero - w;
      return `<div class="cascade-row" aria-hidden="true"><span class="cascade-label">${esc(shortLabel(e, s))}</span><span class="cascade-track"><i class="${s.kwh >= 0 ? 'up' : 'down'}" style="left:${pct(left)};width:${pct(w)}"></i></span><span class="cascade-value">${esc(kwhSigned(s.kwh))}</span></div>`;
    })
    .join('')}</div>`;
}

function stepRow(e: Explanation, s: Step) {
  return {
    title: `${s.label}${s.estimated ? ' (estimée)' : ''}`,
    sub: stepNote(e, s),
    value: kwhSigned(s.kwh),
    color: s.kwh > 0.5 ? '--state-bad' : s.kwh < -0.5 ? '--state-good' : '--text-muted',
    state: true, // #731 (D114): a state, a round dot
  };
}

function offlineBlock(e: Explanation): string {
  if (!e.offline.length) return '';
  return e.offline
    .map((o) =>
      alert(
        o.cut ? 'info' : 'warn',
        `${o.name} : ${offlineText({ from: o.since, to: o.until, ongoing: o.ongoing, cut: o.cut })}`,
        o.cut
          ? 'Son circuit est noté coupé au tableau électrique : pas de données attendues. Ses jours sans relevé ne sont pas à 0 kWh, ils manquent.'
          : o.unmeasured
          ? e.basis === 'linky'
            ? 'Aucun relevé sur l’un des deux mois : sa consommation est comptée avec les autres usages (compteur Linky), des deux côtés, et non comme une hausse ou une baisse.'
            : 'Aucun relevé sur l’un des deux mois : elle est laissée hors de la comparaison, des deux côtés.'
          : o.before
          ? o.estimated !== null
            ? `Sa consommation n’était pas mesurée ces jours-là, un an plus tôt. Le compteur en voyait ≈ ${fmtKwh(o.estimated)} (Linky moins les autres pièces et les usages habituels) : c’est une estimation, comptée dans « ${STEP_LABEL.horsligne} ».`
            : 'Sa consommation n’était pas mesurée ces jours-là, un an plus tôt, et n’a pas pu être estimée : une hausse apparente peut venir de ce trou.'
          : o.estimated !== null
          ?`Sa consommation n’est plus mesurée. Ce mois-ci, le compteur en voit ≈ ${fmtKwh(o.estimated)} (Linky moins les autres pièces et les usages habituels) : c’est une estimation, comptée dans « ${STEP_LABEL.horsligne} ». Hors ligne, le radiateur garde son dernier réglage : ni planning, ni mode absence.`
          : 'Sa consommation n’est plus mesurée et aucun compteur Linky ne permet de l’estimer : sa baisse n’est pas une économie.',
        `<p><a class="link" href="#${routeKey({ page: 'piece', room: o.id })}">Voir la pièce</a></p>`,
      ),
    )
    .join('');
}

/** #346: a radiator switched off on purpose (a stove…): a change of heating, said once. */
function stoppedBlock(e: Explanation): string {
  return e.stopped
    .map((s) =>
      alert(
        'info',
        `${s.name} : radiateur ${s.text}`,
        `${s.stop.label ? `${s.stop.label.charAt(0).toUpperCase()}${s.stop.label.slice(1)}. ` : ''}Pas de données attendues : sa consommation électrique d’avant compte dans « ${STEP_LABEL.mode} », pas dans vos réglages.`,
      ),
    )
    .join('');
}

/**
 * #366: the stove's wood (out of the meter, so out of the parts above, which add up to the change
 * of electricity): its heat and cost both months, and the whole heating electricity + wood.
 */
function woodCard(e: Explanation, { now, ref }: ReturnType<typeof explainWood>, price: number | null): string {
  const heatNow = e.rooms.reduce((s, r) => s + r.now, 0);
  const heatRef = e.rooms.reduce((s, r) => s + r.ref, 0);
  const allNow = heatNow + now.kwh;
  const allRef = heatRef + ref.kwh;
  const eur = (w: { eur: number }, kwh: number) => (price ? `, ≈ ${Math.round(w.eur + kwh * price)} €` : '');
  return `<section class="card" id="explain-wood" aria-labelledby="explain-wood-title">
    <div class="card-head"><h2 id="explain-wood-title">${esc(stoveName())}</h2><span class="sub muted">bois, hors compteur</span></div>
    ${list(
      [
        {
          title: 'Poêle (bois)',
          sub: `≈ ${fmtKwh(now.kwh)} de chaleur et ≈ ${Math.round(now.eur)} € en ${monthShort(e.from)}, contre ≈ ${fmtKwh(ref.kwh)} et ≈ ${Math.round(ref.eur)} € en ${monthShort(e.refFrom)}`,
          value: kwhSigned(now.kwh - ref.kwh), // #731 (D114): no room, no colour square; the words say the usage
        },
        {
          title: 'Chauffage électricité + bois',
          sub: `${fmtKwh(allNow)}${eur(now, heatNow)} contre ${fmtKwh(allRef)}${eur(ref, heatRef)}`,
          value: pctOrDash(allNow, allRef),
        },
      ],
      'Le bois du poêle',
    )}
    <p class="hint muted">Le bois ne passe pas par le compteur : il n’entre pas dans les parts ci-dessus. Chaleur d’après vos achats et les hypothèses de <a class="link" href="#parametres-logement">${GEAR}Mon logement</a>, ${woodSpread(true)}.</p>
  </section>`;
}

function roomsCard(e: Explanation): string {
  if (!e.rooms.length) return '';
  return `<section class="card" id="explain-rooms" aria-labelledby="explain-rooms-title">
    <div class="card-head"><h2 id="explain-rooms-title">Pièce par pièce</h2><span class="sub muted">écart à météo et températures demandées égales</span></div>
    ${list(
      e.rooms.map((r) => ({
        title: r.name,
        sub: r.stopped
          ? `radiateur ${offlineText({ from: r.stopped.from, to: e.to, ongoing: true, stopped: r.stopped })} · changement de mode de chauffage`
          : r.offline
          ? r.run && r.run.to < e.from // read all this month
            ? `${offlineText(r.run)} · ${fmtKwh(r.now)} contre ${r.estimatedRef ? '≈ ' : ''}${fmtKwh(r.ref)}`
            : `${offlineText(r.run ?? { from: e.from, to: e.to, ongoing: false })}${r.estimated ? ` · ≈ ${fmtKwh(r.estimated)} estimés` : ' · plus mesurée'}`
          : `${fmtKwh(r.now)} contre ${fmtKwh(r.ref)}${r.setpoint ? ` · températures demandées ${kwhSigned(r.setpoint)}` : ''}`,
        value: kwhSigned(r.rest),
        color: roomColor(r.id), // #731 (D114): the colour of the room, as everywhere
        href: `#${routeKey({ page: 'piece', room: r.id })}`,
      })),
      'Écart par pièce',
    )}
  </section>`;
}

/** #677: a change in %, signed, or « — » when there is nothing to compare with (pctChange). */
function pctOrDash(now: number, before: number): string {
  const p = pctChange(now, before);
  return p === null ? '—' : signedPct(p);
}

function howText(e: Explanation): string {
  const w = e.weather;
  // #677: the degree days of the reference are above 5 when `weather` is set (explain.ts)
  const wPct = w ? pctChange(w.now, w.ref) : null;
  return `<ul class="hint">
    <li><strong>${STEP_LABEL.meteo}</strong> : le chauffage ${esc(ofMonth(e.refFrom))} multiplié par le rapport des degrés-jours (base 18 °C)${
      w && wPct !== null ? `, ${Math.round(w.now)} contre ${Math.round(w.ref)} (${esc(signedPct(wPct))})` : ' ; météo inconnue sur l’une des périodes : pas de correction'
    }.</li>
    <li><strong>${STEP_LABEL.consignes}</strong> : l’écart de température demandée aux radiateurs, pièce par pièce (moyenne du jour, absences et plannings compris), compté environ 7 % du chauffage par degré (règle de l’ADEME).</li>
    <li><strong>${STEP_LABEL.mode}</strong> : une pièce dont le radiateur est arrêté volontairement (${GEAR}Mon logement, par exemple chauffée par un poêle) : tout son écart, sans météo ni température demandée.</li>
    <li><strong>${STEP_LABEL.pieces}</strong> : ce que chaque pièce a consommé de plus ou de moins une fois la météo et les températures demandées retirées (fenêtres, habitudes, isolation, radiateur).</li>
    <li><strong>${STEP_LABEL.horsligne}</strong> : les pièces sans relevé pendant au moins 48 h. Leur part est estimée chaque jour : compteur Linky − pièces mesurées − autres usages habituels (ajustés au froid sur l’année d’avant), marquée « estimée ».</li>
    <li><strong>${STEP_LABEL.eau}</strong> : le chauffe-eau, mesuré par Intuis.</li>
    <li><strong>${STEP_LABEL.autres}</strong> : ${e.basis === 'linky' ? 'compteur Linky − chauffage − eau chaude (cuisine, éclairage, appareils, veille)' : 'non comptés sans compteur Linky'}.</li>
    <li><strong>Prix du kWh</strong> : les kWh du mois au prix de chaque jour, puis au prix du même jour un an plus tôt, selon votre contrat d’alors. À part des barres, qui comptent des kWh ; l’abonnement n’y est pas.</li>
  </ul>
  <p class="hint muted">Les parts s’additionnent exactement à l’écart. Comparé jour pour jour : ${esc(dayShort(e.from))} – ${esc(dayShort(e.to, true))} contre ${esc(dayShort(e.refFrom))} – ${esc(dayShort(e.refTo, true))}.</p>`;
}

/** Month chosen in the list: a new address (shareable, Back returns to the previous month). */
export function handleChange(t: HTMLInputElement | HTMLSelectElement): boolean {
  if (!('explainMonth' in t.dataset)) return false;
  location.hash = `#${routeKey({ page: 'outil', tool: 'expliquer', month: t.value })}`;
  return true;
}
