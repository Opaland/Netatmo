// #428: ⚙ Mon contrat → « Heures creuses » (lazy). Says which off-peak hours the app applies and
// where they come from (read in the half hours, typed here, or assumed 22 h → 6 h), and lets the
// owner type the ranges of the contract, to the minute (several ranges: night and afternoon).
// Kept on this device, encrypted with the data key; the half hours read win over them.
import { ds } from '../app';
import { alertHtml, waiting } from '../components';
import { MAX_RANGES, SEASON_TEXT, type TypedRange, minuteField, offPeakJson, offPeakSentence, parseHcRanges, periodsText, typedText } from '../offpeak';
import { hasToken, putSecret } from '../settings';
import { OFFPEAK_SECRET, explainHtml } from '../tariff-note';
import { html } from '../trusted';
import { contractInfo, esc, lastDay } from '../ui';
import { tokenHint } from './household-secret';
import { type RefusedForm, keepRefused, offPeakNow, rangesToSend, refusedForm, setTypedRanges, typedRanges } from './offpeak-state';
import { scopeTag } from './settings';
import '../simulators.css';

let message: { ok: boolean; text: string } | null = null;
/** The form stays open once used (it is redrawn after each save). */
let formOpen = false;

const messageHtml = () => {
  const refused = refusedForm(); // said as long as the form shows what was not kept
  return (refused ? alertHtml('bad', esc(refused.why), { role: 'status' }) : '') + (message ? alertHtml(message.ok ? 'info' : 'bad', esc(message.text), { role: 'status' }) : '');
};

export function mountOffPeak(el: HTMLElement | null, repo: () => string) {
  if (!el || !ds) return;
  const hc = offPeakNow(() => el.isConnected && mountOffPeak(el, repo));
  if (!hc) {
    el.innerHTML = html(`<section class="card" id="hc-card">${waiting('des heures creuses')}</section>`);
    return;
  }
  const typed = typedRanges();
  // one empty row more than typed, two at least (a night range and an afternoon one are common)
  const refused = refusedForm(); // #1190: what was typed and not kept, rather than what is
  const base = refused?.shown ?? typed;
  type Row = RefusedForm['rows'][number];
  const filled: Row[] = refused?.rows ?? typed.map((r) => ({ from: minuteField(r.from), to: minuteField(r.to), since: r.since ?? '', season: r.season ?? '' }));
  const rows = [...filled, ...Array<null>(Math.max(0, Math.min(MAX_RANGES, Math.max(2, filled.length + 1)) - filled.length)).fill(null)];
  // #797: « saison » (optional): the second phase of the reform places other ranges in summer
  const season = (v: string, label: string, r: Row | null) => `<option value="${v}"${(r?.season ?? '') === v ? ' selected' : ''}>${label}</option>`;
  // #441: « à compter du » (optional): Enedis moves the ranges from a day it notifies
  const field = (r: Row | null, i: number) => `<div class="sim-form" role="group" aria-label="Plage ${i + 1}" data-hc-row="${i}">
      <label>Plage ${i + 1}, début<input type="time" step="60" data-hc="from" value="${esc(r?.from ?? '')}"></label>
      <label>Plage ${i + 1}, fin<input type="time" step="60" data-hc="to" value="${esc(r?.to ?? '')}"></label>
      <label>Plage ${i + 1}, saison<select data-hc="season">${season('', 'Toute l’année', r)}${season('summer', 'Été seulement', r)}${season('winter', 'Hiver seulement', r)}</select></label>
      <label>Plage ${i + 1}, à compter du (facultatif)<input type="date" data-hc="since" value="${esc(r?.since ?? '')}"></label>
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
    <details class="table-details" id="hc-form"${formOpen || refused || hc.source === 'supposees' ? ' open' : ''}><summary>Saisir les plages de votre contrat</summary>
      <p class="hint">Sur votre facture ou dans votre espace Enedis (« heures creuses »), à la minute près ; une plage peut passer minuit. Quand Enedis change vos plages, gardez les anciennes et saisissez les nouvelles « à compter du » jour annoncé : chaque jour est compté avec les siennes. Heures creuses différentes l’été (${SEASON_TEXT.summer.bounds}) et l’hiver (${SEASON_TEXT.winter.bounds}) ? Choisissez la saison de chaque plage. Les plages saisies avec une saison passent avant les relevés : l’été, les radiateurs éteints ne montrent rien.${typed.length ? ` Saisies : ${esc(typedText(typed))}.` : ''}</p>
      ${rows.map(field).join('')}
      <div class="controls">
        <button type="button" class="btn secondary" id="hc-save">Enregistrer sur cet appareil</button>
        ${typed.length ? '<button type="button" class="link" id="hc-clear">Effacer les plages saisies</button>' : ''}
      </div>
    </details>
    ${ds.source === 'demo' ? '' : explainHtml(typed, lastDay(), ds.records.map((r) => r.day), contractInfo().shared, hasToken() && !!repo() ? null : tokenHint)}
    <div id="hc-msg">${messageHtml()}</div>
  </section>`);
  const d = ds;
  const keep = (ranges: TypedRange[], done: string, shown: TypedRange[], raw: Row[]) =>
    void setTypedRanges(ranges, shown).then((kept) => {
      if (ds !== d) return; // locked meanwhile
      if (kept === 'full') {
        // not redrawn: what is being typed stays in the form
        message = null;
        keepRefused({ rows: raw, shown, why: `Plages non enregistrées : avec celles qu’un autre onglet vient d’ajouter, il y en aurait plus de ${MAX_RANGES}. Votre saisie reste affichée ici : retirez une plage, ici ou dans l’autre onglet, puis enregistrez de nouveau.` });
        const zone = el.querySelector('#hc-msg');
        if (zone) zone.innerHTML = html(messageHtml());
        return;
      }
      keepRefused(null);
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
      message = null;
      keepRefused({ rows: raw, shown: base, why: 'Plage non enregistrée : un début et une fin différents sont attendus (heures et minutes), et une date valide si elle est saisie.' });
      return mountOffPeak(el, repo);
    }
    keep(ranges, ranges.length ? 'Plages enregistrées, chiffrées sur cet appareil' : 'Aucune plage saisie', base, raw);
  });
  el.querySelector('#hc-explain')?.addEventListener('click', () => {
    const redraw = () => el.isConnected && mountOffPeak(el, repo);
    message = { ok: true, text: 'Envoi chiffré en cours…' };
    redraw();
    rangesToSend(d)
      .then(async (now) => {
        if (!now.length) return void (message = { ok: false, text: 'Rien n’a été envoyé : les plages ont été effacées dans un autre onglet.' });
        await putSecret(repo(), OFFPEAK_SECRET, offPeakJson(now));
        message = { ok: true, text: 'Enregistré, scellé en secret : le changement est calculé à la prochaine collecte.' };
      })
      .catch((err: Error) => (message = { ok: false, text: err.message }))
      .finally(redraw);
  });
  el.querySelector('#hc-clear')?.addEventListener('click', () => {
    formOpen = true;
    keep([], 'Plages saisies effacées', typed, []);
  });
}
