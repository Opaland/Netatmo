// #794: what the last change of tariff changes for this home (collector/tariff.py): the figures computed by
// the collection, before and after, then the text the AI wrote around them. Pure, tested in
// tariff-note.test.ts; mounted by views/tariff-note.ts (⚙ Contrat et prix).
import { addDays } from './aggregate';
import { escapeHtml as esc } from './charts';
import { AI_TAG } from './daynote';
import { dayLong } from './glossary';
import type { InsightUsage } from './data';
import { pseudonymLegend, sentFacts, usageLine } from './insight';
import { renderMarkdown } from './markdown';
import type { TypedRange } from './offpeak';

export interface TariffSide {
  cout_total_eur: number;
  dont_abonnement_eur: number;
  part_heures_creuses_pct?: number;
}
export interface TariffNote {
  day: string; // YYYY-MM-DD, the first day of the new tariff
  markdown: string;
  model: string;
  verified?: boolean;
  usage?: InsightUsage;
  pseudonyms?: Record<string, string>;
  facts: { avant: TariffSide; apres: TariffSide; jours_comptes: number; perimetre: string; ecart_eur: number };
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const side = (v: unknown): v is TariffSide => {
  const s = v as TariffSide | null;
  return !!s && typeof s === 'object' && num(s.cout_total_eur) && num(s.dont_abonnement_eur) && (s.part_heures_creuses_pct === undefined || num(s.part_heures_creuses_pct));
};

/** The note, or null: none written, or not the shape the collector writes. */
export function tariffNoteOf(doc: unknown): TariffNote | null {
  if (!doc || typeof doc !== 'object') return null;
  const n = doc as Partial<TariffNote>;
  const f = n.facts;
  const ok =
    typeof n.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.day) && Number.isFinite(Date.parse(n.day)) &&
    typeof n.markdown === 'string' && !!n.markdown.trim() && typeof n.model === 'string' &&
    !!f && typeof f === 'object' && side(f.avant) && side(f.apres) && num(f.jours_comptes) && num(f.ecart_eur) && typeof f.perimetre === 'string';
  return ok ? (n as TariffNote) : null;
}

const daysSince = (day: string, last: string) => (Date.parse(last) - Date.parse(day)) / 86_400_000;

/** Days the card stays after the change: past six months, the year it priced is old. */
const SHOWN_DAYS = 180;

/** The card, '' for a change too old against the last day of data. */
export function tariffNoteHtml(n: TariffNote, last: string): string {
  if (daysSince(n.day, last) > SHOWN_DAYS) return '';
  const { avant, apres, ecart_eur: gap, jours_comptes: days, perimetre } = n.facts;
  const eur = (v: number) => `${Math.round(v).toLocaleString('fr-FR')}\u00a0€`;
  const share = (s: TariffSide) => (s.part_heures_creuses_pct === undefined ? '–' : `${Math.round(s.part_heures_creuses_pct)}\u00a0%`);
  const row = (label: string, a: string, b: string) => `<tr><th scope="row">${label}</th><td>${a}</td><td>${b}</td></tr>`;
  const verdict = gap === 0 ? 'Même coût' : `≈\u00a0${eur(Math.abs(gap))} de ${gap > 0 ? 'plus' : 'moins'}`;
  const legend = pseudonymLegend(n.pseudonyms).filter(([a]) => JSON.stringify(n.facts).includes(`"${a}"`));
  const unverified = n.verified === false ? ' <strong>Attention : certains nombres du texte n’ont pas pu être vérifiés.</strong>' : '';
  return `<section class="card" id="tariff-note" aria-labelledby="tariff-note-title">
    <div class="card-head"><h2 id="tariff-note-title">Votre nouveau tarif</h2></div>
    <p><strong>${verdict}</strong> à usage égal, à compter du ${esc(dayLong(n.day))}.</p>
    <div class="table-wrap" tabindex="0"><table>
      <caption class="sr-only">Vos 12 derniers mois d’avant le changement, comptés avec l’ancien tarif et avec le nouveau</caption>
      <thead><tr><td></td><th scope="col">Avant</th><th scope="col">Après</th></tr></thead>
      <tbody>${row('Coût', eur(avant.cout_total_eur), eur(apres.cout_total_eur))}${row('dont abonnement', eur(avant.dont_abonnement_eur), eur(apres.dont_abonnement_eur))}${row('En heures creuses', share(avant), share(apres))}</tbody>
    </table></div>
    <p class="hint muted">Vos 12 derniers mois d’avant le changement (${days} jours comptés, ${esc(perimetre)}), aux mêmes prix officiels, avec les mêmes habitudes. Ce que vos radiateurs et votre chauffe-eau n’expliquent pas est réparti également sur la journée.</p>
    <h3>L’explication <span class="tag">${esc(AI_TAG)}</span></h3>
    <div class="md">${renderMarkdown(n.markdown, 4)}</div>
    <p class="hint muted">Les chiffres font foi : l’IA ne fait que commenter ceux calculés par l’application.${unverified}</p>
    <p class="hint muted insight-usage">${esc(usageLine(n.model, n.usage))}</p>
    <details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      ${sentFacts(n.facts)}
      ${
        legend.length
          ? `<p class="hint muted">Correspondance des pseudonymes, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, name]) => `<li>${esc(a)} = ${esc(name)}</li>`).join('')}</ul>`
          : ''
      }</details>
  </section>`;
}

/** #794: read by the collection (collector/reglages.py shared_offpeak). */
export const OFFPEAK_SECRET = 'OFFPEAK_JSON';

/** Days after a change during which the collection still explains it (collector/tariff.py RECENT_DAYS). */
export const EXPLAINED_DAYS = 60;

/** Days read in the year before a change, under which the collection computes nothing (collector/tariff.py MIN_DAYS). */
export const PRICED_MIN_DAYS = 300;

/** #794: hand the typed ranges to the collection, for the text of a change of tariff; '' when none is typed.
 * `last`: the last day of data; `read`: the days with a reading; `shared`: the contract is shared; `tokenHint`: why nothing can be saved from here, null when it can. */
export function explainHtml(typed: readonly TypedRange[], last: string, read: Iterable<string>, shared: boolean, tokenHint: string | null): string {
  if (!typed.length) return '';
  if (!typed.some((r) => r.since)) return '<p class="hint muted">Pour faire expliquer un changement de plages par l’IA, saisissez les nouvelles « à compter du » jour annoncé.</p>';
  // #1218: the collection leaves an older change alone, a button would promise a text that never comes
  if (!typed.some((r) => r.since && daysSince(r.since, last) <= EXPLAINED_DAYS)) return `<p class="hint muted" id="hc-too-old">Ce changement a plus de ${EXPLAINED_DAYS} jours : l’IA n’explique qu’un changement à venir ou plus récent.</p>`;
  // the year priced ends on the eve of the latest change, or on the last day of data (collector/tariff.py year_of)
  const day = typed.reduce((max, r) => (r.since && r.since > max ? r.since : max), '');
  const end = day <= last ? addDays(day, -1) : last;
  const start = addDays(end, -364);
  const days = new Set([...read].filter((d) => d >= start && d <= end)).size;
  if (days < PRICED_MIN_DAYS) return `<p class="hint muted" id="hc-too-few">Pas assez de relevés pour expliquer ce changement : il faut au moins ${PRICED_MIN_DAYS} jours relevés dans l’année qui le précède, vos données en ont ${days}${day > last ? ' pour l’instant' : ''}.</p>`;
  // the collection prices the shared contract only (collector/tariff.py latest_change)
  if (!shared) return '<p class="hint muted" id="hc-share-first">Pour faire expliquer ce changement par l’IA, partagez d’abord votre contrat (« Contrat partagé », dans Paramètres) : la collecte calcule avec lui.</p>';
  return `<div class="controls"><button type="button" class="btn secondary" id="hc-explain"${tokenHint === null ? '' : ' disabled'}>Faire expliquer ce changement</button></div>
    <p class="hint muted">${
      tokenHint ??
      `Ces plages sont scellées dans le secret du dépôt <code>${OFFPEAK_SECRET}</code>, et la collecte de la nuit calcule ce qu’elles changent pour vous. Avec une clé Anthropic, l’IA l’explique ici ; les heures elles-mêmes ne lui sont pas envoyées. « Effacer les plages saisies » ne retire pas cette copie : supprimez pour cela le secret dans GitHub.`
    }</p>`;
}
