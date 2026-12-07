// #721: the card « Électroménager commenté » of the Électroménager page: the comment the AI wrote on the
// appliances of the last month (collector/appliances.py), and the figures the collector computed for it,
// read from the facts that were sent (the app recomputes nothing: one rule, the collector's, AGENTS.md
// §5). Tagged « rédigée par l'IA », « Les chiffres font foi », what was sent shown. Pure, tested in
// appliance-note.test.ts; mounted by views/appliances.ts.
import type { ApplianceNote } from './data';
import { AI_TAG } from './daynote';
import { pseudonymLegend, usageLine } from './insight';
import { renderMarkdown } from './markdown';
import { escapeHtml as esc } from './charts';

export const APPLIANCE_NOTE_TITLE = 'Électroménager commenté';
/** Said on the card: the plugs give one reading a day (D105–D109), so a « cycle » is a day of operation;
 * the collector's own definition (its threshold) when the facts carry it. */
export function runDayText(facts: unknown): string {
  const def = facts && typeof facts === 'object' ? (facts as Record<string, unknown>).jour_de_fonctionnement : null;
  return `Pas de cycle compté : les prises ne donnent qu’un relevé par jour. Un « jour de fonctionnement » est ${typeof def === 'string' && def ? def : 'un jour où l’appareil a tourné'}.`;
}

const nf = (d: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d });
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const eur = (v: number) => `${nf(2).format(v)} €`;
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « novembre 2026 » from « 2026-11 ». */
export function monthLabel(period: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${MONTHS[+m[2] - 1]} ${m[1]}` : period;
}

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((r): r is Row => !!r && typeof r === 'object') : []);

/** The real name of a row (« prise 2 » → the name kept in the encrypted note), else the pseudonym. */
function nameOf(row: Row, names: Record<string, string> | undefined): string {
  const alias = typeof row.appareil === 'string' ? row.appareil : '';
  const real = names && Object.hasOwn(names, alias) ? names[alias] : '';
  return real || alias || 'Appareil';
}

/**
 * One line per appliance, from the facts the collector computed: days of operation, kWh per day of
 * operation, estimated cost and off-peak saving (washing machine, dryer); kWh per day over 30 days
 * against the 90 before and the drift (fridge, freezer). Shapes the collector does not write are skipped.
 */
export function applianceLines(facts: unknown, names?: Record<string, string>): { text: string; drift: boolean }[] {
  const f = facts && typeof facts === 'object' ? (facts as Row) : {};
  const out: { text: string; drift: boolean }[] = [];
  for (const r of rows(f.appareils_a_cycles)) {
    if (!num(r.jours_de_fonctionnement)) continue;
    const n = r.jours_de_fonctionnement;
    const parts = [`${n} jour${n > 1 ? 's' : ''} de fonctionnement`];
    if (num(r.jours_mesures) && num(f.jours_du_mois) && r.jours_mesures < f.jours_du_mois) parts.push(`${r.jours_mesures} jours mesurés sur ${f.jours_du_mois}`);
    if (num(r.kwh_par_jour_de_fonctionnement)) parts.push(`${nf(2).format(r.kwh_par_jour_de_fonctionnement)} kWh par jour de fonctionnement`);
    if (num(r.cout_estime_eur)) parts.push(`environ ${eur(r.cout_estime_eur)} au contrat`);
    if (num(r.economie_si_tout_en_heures_creuses_eur)) parts.push(`${eur(r.economie_si_tout_en_heures_creuses_eur)} de moins si tout passait en heures creuses`);
    out.push({ text: `${nameOf(r, names)} : ${parts.join(', ')}`, drift: false });
  }
  for (const r of rows(f.froid)) {
    if (!num(r.kwh_par_jour_30_derniers_jours)) continue;
    let text = `${nameOf(r, names)} : ${nf(2).format(r.kwh_par_jour_30_derniers_jours)} kWh par jour sur les 30 derniers jours`;
    if (num(r.kwh_par_jour_90_jours_precedents)) text += `, ${nf(2).format(r.kwh_par_jour_90_jours_precedents)} kWh les 90 jours d’avant`;
    if (num(r.evolution_pct)) text += ` (${r.evolution_pct > 0 ? '+' : r.evolution_pct < 0 ? '−' : ''}${nf(0).format(Math.abs(r.evolution_pct))} %)`;
    const drift = r.derive_au_dela_du_seuil === true;
    const seuil = num(f.seuil_derive_pct) ? `+${f.seuil_derive_pct} %` : 'le seuil';
    if (drift) text += ` : dérive au-delà de ${seuil}, sans temps plus chaud dehors`;
    else if (r.derive_au_dela_du_seuil === false)
      text += num(r.evolution_pct) && num(f.seuil_derive_pct) && r.evolution_pct >= f.seuil_derive_pct ? ' : hausse par temps plus chaud dehors, pas comptée comme une dérive' : ` : sous le seuil de dérive (${seuil})`;
    else if (typeof r.tendance === 'string') text += ` : tendance ${r.tendance}`;
    out.push({ text, drift });
  }
  return out;
}

/** The card (a string: the sink wraps it with `html`). */
export function applianceNoteHtml(note: ApplianceNote): string {
  const verified = note.verified === false ? ' <strong>Attention : certains nombres du texte n’ont pas pu être vérifiés.</strong>' : '';
  const lines = applianceLines(note.facts, note.pseudonyms);
  const legend = pseudonymLegend(note.pseudonyms).filter(([a]) => a.startsWith('prise ')); // the plugs: what this note sends
  return `<section class="card insight appliance-note" id="appl-note" aria-labelledby="appl-note-title">
    <div class="card-head"><h2 id="appl-note-title">${esc(APPLIANCE_NOTE_TITLE)}</h2><span class="tag">${esc(AI_TAG)}</span></div>
    <p class="card-sub">${esc(monthLabel(note.period))}</p>
    <div class="md">${renderMarkdown(note.markdown, 4)}</div>
    ${
      lines.length
        ? `<h3 class="appl-note-sub">Les chiffres calculés</h3>
    <ul class="facts appl-note-figures">${lines.map((l) => `<li${l.drift ? ' class="appl-note-drift"' : ''}>${l.drift ? '<strong>' : ''}${esc(l.text)}${l.drift ? '</strong>' : ''}</li>`).join('')}</ul>`
        : ''
    }
    <p class="hint muted">${esc(runDayText(note.facts))}</p>
    <p class="hint muted day-note-trust">Les chiffres font foi : l’IA ne fait que commenter ceux calculés par l’application.${verified}</p>
    <p class="hint muted insight-usage">${esc(usageLine(note.model, note.usage))}</p>
    ${
      note.facts
        ? `<details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      <pre class="facts-json">${esc(JSON.stringify(note.facts, null, 2))}</pre>
      ${
        legend.length
          ? `<p class="hint muted">Les appareils sont envoyés sous un pseudonyme et leur type. Correspondance, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, n]) => `<li>${esc(a)} = ${esc(n)}</li>`).join('')}</ul>`
          : ''
      }</details>`
        : ''
    }</section>`;
}
