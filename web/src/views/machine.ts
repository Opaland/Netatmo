// #1200: the card « Quand lancer une machine », first on the « Électroménager » page (loaded on
// demand with it). Nothing without off-peak hours in the contract, nor in tenant mode (one average
// price for every kWh). Rules and texts: machine.ts. The card is redrawn when the range changes and
// when the page comes back to the front: a « maintenant » left on screen would become false.
import { addDays, minusYears } from '../aggregate';
import { ds, onLock } from '../app';
import type { Plug } from '../breakdown';
import { countedNote, list, waiting } from '../components';
import { localNow } from '../curve';
import { fmtKwh, withUnit } from '../glossary';
import { GEAR, icon } from '../icons';
import { RUN_DAY_MIN_KWH, gainText, hasOffPeak, momentText, offPeakMoment, shiftGains } from '../machine';
import { periodAt } from '../offers';
import { offPeakSentence, rangesOfDay } from '../offpeak';
import { tenant } from '../tenant';
import { html } from '../trusted';
import { contracts, esc, hcHpAt, lastDay, priceMode } from '../ui';
import { offPeakNow } from './offpeak-state';

export const MACHINE_ZONE = '<div id="machine-zone"></div>';
const CONTRACT = `<a class="link" href="#parametres-contrat">${GEAR}Contrat et prix</a>`;

let timer = 0;
let redraw: (() => void) | null = null;
const forget = () => {
  clearTimeout(timer);
  redraw = null;
};
// #232: nothing computed from the data survives the lock
onLock(forget);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') redraw?.();
});

const card = (body: string) => `<section class="card" id="machine-card" aria-labelledby="machine-title">
    <div class="card-head"><h2 id="machine-title">Quand lancer une machine</h2></div>${body}</section>`;

/** Fill the zone of the page; `plugs`: those of the page, with every day measured. */
export function mountMachine(plugs: Plug[]) {
  forget();
  const zone = document.getElementById('machine-zone');
  if (!zone || !ds) return;
  const again = () => {
    if (zone.isConnected) mountMachine(plugs);
    else if (redraw === again) forget(); // the page was left; a newer card keeps its own timer
  };
  const tz = ds.meta.home.timezone || 'Europe/Paris';
  const now = Date.now();
  const today = localNow(tz, now).day;
  const price = hcHpAt(today);
  const offer = priceMode() === 'trve' ? (periodAt(contracts(), today)?.offer ?? null) : null;
  // the contract alone may already say « no off-peak hours »: nothing is then read nor shown
  if (tenant().on || !hasOffPeak(price, true, offer)) {
    zone.replaceChildren();
    return;
  }
  const hc = offPeakNow(again);
  if (!hc) {
    zone.innerHTML = html(price ? card(waiting('des heures creuses')) : '');
    return;
  }
  const known = hc.source !== 'supposees';
  if (!hasOffPeak(price, known, offer)) {
    zone.replaceChildren();
    return;
  }
  let head = `<p class="hint" id="machine-unknown">Les plages de vos heures creuses ne sont ni dans vos relevés ni saisies : saisissez-les dans ${CONTRACT} pour savoir si c’est le bon moment.</p>`;
  if (known) {
    const m = offPeakMoment((day) => rangesOfDay(hc, day), now, tz);
    const t = momentText(m);
    head = `<div class="verdict${m.on ? ' verdict-low' : ''}" id="machine-now"><span class="verdict-icon" aria-hidden="true">${icon(m.on ? 'check' : 'info', 'inline')}</span>
      <div><p class="verdict-title">${esc(t.title)}</p><p class="verdict-sub">${esc(t.sub)}</p></div></div>`;
    redraw = again;
    if (m.next) timer = window.setTimeout(again, m.next.at - now);
  }
  const last = lastDay();
  const gains = price ? shiftGains(plugs, addDays(minusYears(last), 1), last, price) : [];
  const perKwh = (v: number) => withUnit(v.toLocaleString('fr-FR', { maximumFractionDigits: 4 }), '€');
  zone.innerHTML = html(
    card(`${head}
    ${
      price && gains.length
        ? `<h3 id="machine-gains-title">Un jour d’utilisation décalé en heures creuses rapporte</h3>
    ${list(gains.map((g) => ({ title: g.name, ...gainText(g) })), 'Gain d’un jour d’utilisation décalé, par appareil')}
    <p class="hint" id="machine-assumption">Hypothèse : toute l’énergie du jour passe des heures pleines (${perKwh(price.hp)} le kWh) aux heures creuses (${perKwh(price.hc)}). C’est donc le gain le plus grand possible : les prises ne donnent qu’un total par jour, l’heure réelle d’un cycle n’est pas connue.</p>`
        : ''
    }
    ${price ? '' : `<p class="hint">Ajoutez vos prix dans ${CONTRACT} pour voir ce que l’attente rapporte.</p>`}
    ${countedNote(
      `${known ? `${esc(offPeakSentence(hc).replace(/^H/, 'h'))}, à l’heure ${tz === 'Europe/Paris' ? 'de Paris' : 'du logement'}` : 'plages inconnues'}${price && gains.length ? ` ; jours d’au moins ${fmtKwh(RUN_DAY_MIN_KWH)} relevés sur les 12 derniers mois, aux prix d’aujourd’hui` : ''}.`,
    )}`),
  );
}
