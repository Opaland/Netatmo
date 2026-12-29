// #428: ⚙ Mon contrat → « Heures creuses » (lazy). Says which off-peak hours the app applies and
// where they come from (read in the half hours, typed here, or assumed 22 h → 6 h), and lets the
// owner type the ranges of the contract, to the minute (several ranges: night and afternoon).
// Kept on this device, encrypted with the data key; the half hours read win over them.
import { ds } from '../app';
import { alertHtml, waiting } from '../components';
import { MAX_RANGES, SEASON_TEXT, type Season, type TypedRange, offPeakJson, offPeakSentence, parseHcRanges, periodsText, typedText } from '../offpeak';
import { hasToken, putSecret } from '../settings';
import { html } from '../trusted';
import { esc } from '../ui';
import { tokenHint } from './household-secret';
import { offPeakNow, setTypedRanges, typedRanges } from './offpeak-state';
import { scopeTag } from './settings';
import '../simulators.css';

let message: { ok: boolean; text: string } | null = null;
/** The form stays open once used (it is redrawn after each save). */
let formOpen = false;

/** #794: read by the collection (collector/reglages.py shared_offpeak). */
export const OFFPEAK_SECRET = 'OFFPEAK_JSON';

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** #794: hand the typed ranges to the collection, for the text of a change of tariff; '' without a dated range. */
function explainHtml(typed: TypedRange[], canWrite: boolean): string {
  if (!typed.length || ds!.source === 'demo') return '';
  if (!typed.some((r) => r.since)) return '<p class="hint muted">Pour faire expliquer un changement de plages par l’IA, saisissez les nouvelles « à compter du » jour annoncé.</p>';
  return `<div class="controls"><button type="button" class="btn secondary" id="hc-explain"${canWrite ? '' : ' disabled'}>Faire expliquer ce changement</button></div>
    <p class="hint muted">${
      canWrite
        ? `Ces plages sont scellées dans le secret du dépôt <code>${OFFPEAK_SECRET}</code>, et la collecte de la nuit calcule ce qu’elles changent pour vous. Avec une clé Anthropic, l’IA l’explique ici ; les heures elles-mêmes ne lui sont pas envoyées.`
        : tokenHint
    }</p>`;
}

export function mountOffPeak(el: HTMLElement | null, repo: () => string) {
  if (!el || !ds) return;
  const hc = offPeakNow(() => el.isConnected && mountOffPeak(el, repo));
  if (!hc) {
    el.innerHTML = html(`<section class="card" id="hc-card">${waiting('des heures creuses')}</section>`);
    return;
  }
  const typed = typedRanges();
  // one empty row more than typed, two at least (a night range and an afternoon one are common)
  const rows = [...typed, ...Array<null>(Math.max(0, Math.min(MAX_RANGES, Math.max(2, typed.length + 1)) - typed.length)).fill(null)];
  // #797: « saison » (optional): the second phase of the reform places other ranges in summer
  const season = (v: Season | '', label: string, r: TypedRange | null) => `<option value="${v}"${(r?.season ?? '') === v ? ' selected' : ''}>${label}</option>`;
  // #441: « à compter du » (optional): Enedis moves the ranges from a day it notifies
  const field = (r: TypedRange | null, i: number) => `<div class="sim-form" role="group" aria-label="Plage ${i + 1}" data-hc-row="${i}">
      <label>Plage ${i + 1}, début<input type="time" step="60" data-hc="from" value="${r ? hhmm(r.from) : ''}"></label>
      <label>Plage ${i + 1}, fin<input type="time" step="60" data-hc="to" value="${r ? hhmm(r.to) : ''}"></label>
      <label>Plage ${i + 1}, saison<select data-hc="season">${season('', 'Toute l’année', r)}${season('summer', 'Été seulement', r)}${season('winter', 'Hiver seulement', r)}</select></label>
      <label>Plage ${i + 1}, à compter du (facultatif)<input type="date" data-hc="since" value="${r?.since ?? ''}"></label>
    </div>`;
  // #797 (D142, question 3): what the half hours show stays on the screen next to what is typed per season
  const control =
    hc.seasonal && hc.source === 'releves' && (['summer', 'winter'] as const).every((s) => hc.seasonal![s].at(-1)?.declared)
      ? `<p class="hint muted" id="hc-read">Pour contrôle, vos relevés des jours chauffés montrent : ${esc(periodsText(hc.periods))}.</p>`
      : '';
  el.innerHTML = html(`<section class="card" id="hc-card" aria-labelledby="hc-title">
    <div class="card-head"><h2 id="hc-title">Heures creuses</h2>${scopeTag('appareil')}</div>
    <p class="hint" id="hc-now">${esc(offPeakSentence(hc))}.</p>${control}
    <p class="hint muted">Elles servent au simulateur solaire, à la recharge d’une voiture et aux plannings. Les relevés à la demi-heure des radiateurs passent avant ce qui est saisi ici, sauf les plages saisies pour une saison ; sans relevé ni saisie, 22 h → 6 h est supposé.</p>
    <details class="table-details" id="hc-form"${formOpen || hc.source === 'supposees' ? ' open' : ''}><summary>Saisir les plages de votre contrat</summary>
      <p class="hint">Sur votre facture ou dans votre espace Enedis (« heures creuses »), à la minute près ; une plage peut passer minuit. Quand Enedis change vos plages, gardez les anciennes et saisissez les nouvelles « à compter du » jour annoncé : chaque jour est compté avec les siennes. Heures creuses différentes l’été (${SEASON_TEXT.summer.bounds}) et l’hiver (${SEASON_TEXT.winter.bounds}) ? Choisissez la saison de chaque plage. Les plages saisies avec une saison passent avant les relevés : l’été, les radiateurs éteints ne montrent rien.${typed.length ? ` Saisies : ${esc(typedText(typed))}.` : ''}</p>
      ${rows.map(field).join('')}
      <div class="controls">
        <button type="button" class="btn secondary" id="hc-save">Enregistrer sur cet appareil</button>
        ${typed.length ? '<button type="button" class="link" id="hc-clear">Effacer les plages saisies</button>' : ''}
      </div>
    </details>
    ${explainHtml(typed, hasToken() && !!repo())}
    ${message ? alertHtml(message.ok ? 'info' : 'bad', esc(message.text), { role: 'status' }) : ''}
  </section>`);
  const keep = (ranges: TypedRange[], done: string) =>
    void setTypedRanges(ranges).then((kept) => {
      message = { ok: true, text: kept ? `${done}.` : `${done} (gardées jusqu’au verrouillage seulement : cet appareil n’a pas pu les chiffrer).` };
      if (el.isConnected) mountOffPeak(el, repo);
    });
  el.querySelector('#hc-save')?.addEventListener('click', () => {
    formOpen = true;
    const raw = [...el.querySelectorAll<HTMLElement>('[data-hc-row]')]
      .map((f) => {
        const v = (k: string) => f.querySelector<HTMLInputElement>(`[data-hc="${k}"]`)!.value;
        return { from: v('from'), to: v('to'), since: v('since'), season: f.querySelector<HTMLSelectElement>('[data-hc="season"]')!.value };
      })
      .filter((r) => r.from || r.to || r.since); // a season alone, on a row without hours, is no range
    const ranges = parseHcRanges(raw);
    if (ranges.length !== raw.length) {
      message = { ok: false, text: 'Plage non enregistrée : un début et une fin différents sont attendus (heures et minutes), et une date valide si elle est saisie.' };
      return mountOffPeak(el, repo);
    }
    keep(ranges, ranges.length ? 'Plages enregistrées, chiffrées sur cet appareil' : 'Aucune plage saisie');
  });
  el.querySelector('#hc-explain')?.addEventListener('click', () => {
    const redraw = () => el.isConnected && mountOffPeak(el, repo);
    message = { ok: true, text: 'Envoi chiffré en cours…' };
    redraw();
    putSecret(repo(), OFFPEAK_SECRET, offPeakJson(typed))
      .then(() => (message = { ok: true, text: 'Enregistré, scellé en secret : le changement est calculé à la prochaine collecte.' }))
      .catch((err: Error) => (message = { ok: false, text: err.message }))
      .finally(redraw);
  });
  el.querySelector('#hc-clear')?.addEventListener('click', () => {
    formOpen = true;
    keep([], 'Plages saisies effacées');
  });
}
