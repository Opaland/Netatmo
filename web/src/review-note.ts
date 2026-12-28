// #722: the review of a heating season or of a year written by the AI (collector/review.py), shown in the
// Rapport annuel: the text, then the figures the collector computed for it, read from the facts that
// were sent (the app recomputes nothing: « à climat égal » is the rule of perDjuChange, the collector's
// copy held to the same cases, web/src/__fixtures__/climat-egal.json, AGENTS.md §5). Tagged « rédigée
// par l'IA », « Les chiffres font foi », what was sent shown. Pure, tested in review-note.test.ts;
// mounted on demand by views/review.ts.
import type { ApplianceNote } from './data';
import { AI_TAG } from './daynote';
import { pseudonymLegend, usageLine, sentFacts } from './insight';
import { renderMarkdown } from './markdown';
import { escapeHtml as esc } from './charts';

/** The periods a report of `year` shows: the season that ends in it, then the year itself. */
export function reviewPeriodsFor(year: number): string[] {
  return [`saison-${year - 1}-${year}`, `annee-${year}`];
}

/**
 * « Bilan de l’hiver 2025-2026, d’octobre à avril », « Bilan de l’année 2025 ». D167: not « saison de
 * chauffe », the name of the screens for 1 September to 31 August (glossary.ts).
 */
export function reviewTitle(period: string): string {
  const season = /^saison-(\d{4})-(\d{4})$/.exec(period);
  if (season) return `Bilan de l’hiver ${season[1]}-${season[2]}, d’octobre à avril`;
  const year = /^annee-(\d{4})$/.exec(period);
  return year ? `Bilan de l’année ${year[1]}` : 'Bilan';
}

/** [first, last] day of a period key (collector/review.py bounds: a season is October to April). */
export function reviewBounds(period: string): [string, string] | null {
  const season = /^saison-(\d{4})-(\d{4})$/.exec(period);
  if (season) return [`${season[1]}-10-01`, `${season[2]}-04-30`];
  const year = /^annee-(\d{4})$/.exec(period);
  return year ? [`${year[1]}-01-01`, `${year[1]}-12-31`] : null;
}

type Row = Record<string, unknown>;
const nf = (d: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d });
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((r): r is Row => !!r && typeof r === 'object') : []);
// a number never parted from its unit at the end of a line (« 16 » / « € »)
const eur = (v: number) => `${nf(0).format(v)}\u00a0€`;
const kwh = (v: number, d = 0) => `${nf(d).format(v)}\u00a0kWh`;
const signed = (p: number) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${nf(0).format(Math.abs(p))} %`;

/** The real names in place of the pseudonyms (« Pièce A » → « Salon »), whole words. */
export function withNames(text: string, names: Record<string, string> | undefined): string {
  // whole words: « Pièce A » is never found inside « Pièce AA », so no order is needed
  for (const [alias, name] of Object.entries(names ?? {}).filter(([a, n]) => a && n)) text = text.replace(new RegExp(`(?<![\\p{L}\\d])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, 'gu'), () => name);
  return text;
}

/**
 * #1031: a review is written once and stays, while the report beside it is computed again each time. Since
 * #1024 the facts of a review say how many days without a reading left the comparison; a review with a
 * comparison and no such count, on a period that has some (`lostDays`), was written when they counted 0.
 */
export function oldRuleText(facts: unknown, lostDays: boolean): string {
  const cmp = obj(obj(facts).comparaison);
  return lostDays && num(cmp.evolution_pct) && !num(cmp.jours_hors_comparaison)
    ? 'Texte écrit quand un jour sans relevé comptait encore pour zéro : son évolution peut différer de celle du Rapport, qui fait foi.'
    : '';
}

/**
 * The figures of the review, from the facts the collector computed: the total and its cost, the change
 * « à climat égal » with the kWh per degree day of both periods, the rooms left out of the comparison;
 * then the three ways to save, in their rank, with the kWh and the euros, and their hypothesis (said once:
 * it is the same rule for the three). Shapes the collector does not write are skipped.
 */
export function reviewFigures(
  facts: unknown,
  names?: Record<string, string>,
): { figures: string[]; tracks: string[]; tracksTitle: string; hypothesis: string } {
  const f = obj(facts);
  const figures: string[] = [];
  if (num(f.total_kwh)) figures.push(`Consommation : ${kwh(f.total_kwh)}${num(f.cout_energie_estime_eur) ? `, environ ${eur(f.cout_energie_estime_eur)} d’énergie (abonnement exclu)` : ''}`);
  const cmp = obj(f.comparaison);
  if (num(cmp.evolution_a_climat_egal_pct))
    figures.push(
      `À climat égal : ${signed(cmp.evolution_a_climat_egal_pct)} par degré-jour${
        num(cmp.chauffage_kwh_par_dju) && num(cmp.chauffage_kwh_par_dju_periode_precedente) ? ` (${kwh(cmp.chauffage_kwh_par_dju, 2)} contre ${nf(2).format(cmp.chauffage_kwh_par_dju_periode_precedente)})` : ''
      }`,
    );
  else if (num(cmp.evolution_pct)) figures.push(`Évolution : ${signed(cmp.evolution_pct)} (pas de comparaison à climat égal : hiver trop doux ou pas de chauffage avant)`);
  const out = Array.isArray(cmp.pieces_hors_comparaison) ? cmp.pieces_hors_comparaison.filter((p): p is string => typeof p === 'string') : [];
  if (out.length) figures.push(`Hors comparaison, non mesurés sur les deux périodes : ${out.map((p) => withNames(p, names)).join(', ')}`);
  // #1024: the days no room was read, out of both periods
  if (num(cmp.jours_hors_comparaison)) figures.push(`${cmp.jours_hors_comparaison} jour${cmp.jours_hors_comparaison > 1 ? 's' : ''} sans relevé, hors comparaison`);
  // #1030: the radiators switched off on purpose, whose fall has a known cause
  for (const r of rows(cmp.radiateurs_arretes_volontairement))
    if (str(r.piece)) figures.push(`${withNames(str(r.piece), names)} : radiateur arrêté volontairement${str(r.depuis) ? ` depuis ${str(r.depuis)}` : ''}`);
  const kept = rows(f.pistes).filter((t) => str(t.piste) && num(t.kwh_economises));
  const tracks = kept.map((t) => {
      const setpoint = num(t.consigne_moyenne_c) && num(t.consigne_proposee_c) ? ` (de ${nf(1).format(t.consigne_moyenne_c)} à ${nf(1).format(t.consigne_proposee_c)} °C en moyenne)` : '';
      const gain = num(t.eur_economises) ? `environ ${eur(t.eur_economises)} (${kwh(t.kwh_economises as number)})` : `environ ${kwh(t.kwh_economises as number)}`;
    return `${withNames(str(t.piste), names)}${setpoint} : ${gain}`;
  });
  const hypothesis = str(rows(f.pistes)[0]?.hypothese);
  const inEuros = kept.length > 0 && kept.every((t) => num(t.eur_economises));
  return { figures, tracks, tracksTitle: tracksTitle(tracks.length, inEuros), hypothesis: hypothesis ? `Hypothèse : ${hypothesis}.` : '' };
}

const COUNT = ['', 'Une piste', 'Deux pistes', 'Trois pistes'];

/** #828: the title says how many ways there are (collector/review.py gives up to MAX_TRACKS, fewer in a
 * home with fewer active rooms) and what ranks them: euros with a shared contract, kWh without one. */
export function tracksTitle(count: number, inEuros: boolean): string {
  const what = COUNT[count] ?? `${count} pistes`;
  if (!count) return '';
  if (count === 1) return `${what}, en ${inEuros ? 'euros' : 'kWh'} économisés`;
  return `${what}, classées par ${inEuros ? 'euros' : 'kWh'} économisés`;
}

/** The card (a string: the sink wraps it with `html`). */
export function reviewNoteHtml(note: ApplianceNote, lostDays = false): string {
  const id = `review-${note.period.replace(/[^\w-]/g, '')}`;
  const verified = note.verified === false ? ' <strong>Attention : certains nombres du texte n’ont pas pu être vérifiés.</strong>' : '';
  const { figures, tracks, tracksTitle: tracksHead, hypothesis } = reviewFigures(note.facts, note.pseudonyms);
  const f = obj(note.facts);
  const oldRule = oldRuleText(note.facts, lostDays);
  const legend = pseudonymLegend(note.pseudonyms).filter(([a]) => a.startsWith('Pièce ') || a.startsWith('prise '));
  return `<section class="insight review-note" id="${id}" aria-labelledby="${id}-title">
    <div class="card-head"><h3 id="${id}-title">${esc(reviewTitle(note.period))}</h3><span class="tag">${esc(AI_TAG)}</span></div>
    ${str(f.periode) ? `<p class="card-sub">${esc(str(f.periode))}${str(f.periode_precedente) ? `, comparé à la même période un an avant` : ''}</p>` : ''}
    ${oldRule ? `<p class="hint review-old-rule">${esc(oldRule)}</p>` : ''}
    <div class="md">${renderMarkdown(note.markdown, 4)}</div>
    ${figures.length ? `<h4 class="review-sub">Les chiffres calculés</h4><ul class="facts review-figures">${figures.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    ${
      tracks.length
        ? `<h4 class="review-sub">${esc(tracksHead)}</h4><ol class="review-tracks">${tracks.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
    ${hypothesis ? `<p class="hint muted review-hypothesis">${esc(hypothesis)} Une estimation, pas une mesure.</p>` : ''}`
        : ''
    }
    <p class="hint muted day-note-trust">Les chiffres font foi : l’IA ne fait que rédiger autour de ceux calculés par l’application.${verified}</p>
    <p class="hint muted insight-usage">${esc(usageLine(note.model, note.usage))}</p>
    ${
      note.facts
        ? `<details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      ${sentFacts(note.facts)}
      ${
        legend.length
          ? `<p class="hint muted">Les pièces et les prises sont envoyées sous un pseudonyme. Correspondance, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, n]) => `<li>${esc(a)} = ${esc(n)}</li>`).join('')}</ul>`
          : ''
      }</details>`
        : ''
    }</section>`;
}
