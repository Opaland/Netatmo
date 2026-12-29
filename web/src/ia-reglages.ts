// #792: at most three changes of the heating schedule, found and costed by the collector
// (collector/programmation.py), chosen and worded by the AI, shown in Outils → « Mes plannings ». The
// figures of each line are the collector's; the AI only wrote the sentence under them, and the card says
// so. Read-only: the owner changes the schedule in the Intuis app. Pure, tested in ia-reglages.test.ts;
// mounted by views/plannings.ts.
import { addDays } from './aggregate';
import { escapeHtml as esc } from './charts';
import { ADEME_PER_DEGREE } from './checks';
import type { InsightUsage } from './data';
import { fmt1 } from './glossary';
import { pseudonymLegend, sentFacts, usageLine } from './insight';
import { renderMarkdown } from './markdown';

export interface Reglage {
  room: string; // raw room id
  name: string;
  when: string; // « la nuit, de 22 h à 7 h »
  from_c: number;
  to_c: number;
  kwh: number; // over the month
  eur?: number;
  markdown: string;
}
export interface Reglages {
  period: string; // YYYY-MM
  month: string; // « novembre 2026 »
  model: string;
  proposals: Reglage[];
  verified?: boolean;
  facts?: unknown;
  pseudonyms?: Record<string, string>;
  usage?: InsightUsage;
}

export const REGLAGES_TITLE = 'Réglages proposés';
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown) => typeof v === 'string' && !!v.trim();

/** The proposals, or null: none written, or not the shape the collector writes. A bad line is dropped. */
export function reglagesOf(doc: unknown): Reglages | null {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const d = doc as Partial<Reglages>;
  if (!text(d.period) || !text(d.month) || !text(d.model) || !Array.isArray(d.proposals)) return null;
  const proposals = (d.proposals as unknown[]).filter((p): p is Reglage => {
    if (!p || typeof p !== 'object') return false;
    const r = p as Partial<Reglage>;
    return text(r.room) && text(r.name) && text(r.when) && text(r.markdown) && num(r.from_c) && num(r.to_c) && num(r.kwh) && (r.eur === undefined || num(r.eur));
  });
  return proposals.length ? ({ ...d, proposals } as Reglages) : null;
}

/** The month before the last day of data (which may be still running): a proposal is shown until the end of
 * the month after its own, then no longer (the schedule may have been changed since, and a month without a
 * proposal writes nothing). */
export const monthBefore = (lastDay: string) => addDays(`${lastDay.slice(0, 7)}-01`, -1).slice(0, 7);

function sentHtml(doc: Reglages): string {
  const legend = pseudonymLegend(doc.pseudonyms).filter(([a]) => a.startsWith('Pièce '));
  return `<details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      ${sentFacts(doc.facts)}
      ${
        legend.length
          ? `<p class="hint muted">Les pièces sont envoyées sous un pseudonyme. Correspondance, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, n]) => `<li>${esc(a)} = ${esc(n)}</li>`).join('')}</ul>`
          : ''
      }</details>`;
}

/**
 * The card, '' when its month is over (`monthBefore`). `grouped`, given in the household view only: the
 * rooms merged there (their schedules are not detailed): their proposals are counted, never shown, and what
 * was sent, which names every room, is left out whichever proposals were kept.
 */
export function reglagesHtml(doc: Reglages, lastDay: string, grouped?: (room: string) => boolean): string {
  if (doc.period < monthBefore(lastDay)) return '';
  const shown = doc.proposals.filter((p) => !grouped?.(p.room));
  const hidden = doc.proposals.length - shown.length;
  const gain = (p: Reglage) => `≈ ${p.eur === undefined ? '' : `${p.eur} €, `}${p.kwh} kWh sur le mois`;
  const unverified = doc.verified === false ? ' <strong>Attention : certains nombres du texte n’ont pas pu être vérifiés.</strong>' : '';
  return `<section class="card" id="ia-reglages" aria-labelledby="ia-reglages-title">
    <div class="card-head"><h2 class="t-card" id="ia-reglages-title">${esc(REGLAGES_TITLE)}</h2><span class="tag">${esc("rédigés par l'IA")}</span></div>
    <p class="card-sub">D’après ${esc(doc.month)}</p>
    ${
      shown.length
        ? `<ol class="plan-rises">${shown
            .map(
              (p) => `<li><p><b>${esc(p.name)} : ${esc(fmt1(p.from_c))} → ${esc(fmt1(p.to_c))} °C</b></p>
        <p>${esc(p.when)} · ${esc(gain(p))}</p>
        <div class="md">${renderMarkdown(p.markdown, 3)}</div></li>`,
            )
            .join('')}</ol>`
        : ''
    }
    ${hidden ? `<p class="hint" id="ia-reglages-hidden">${hidden > 1 ? `${hidden} propositions concernent` : 'Une proposition concerne'} les chambres, regroupées dans la vue foyer.</p>` : ''}
    <p class="hint muted">Rien n’est changé à votre place : à régler vous-même dans l’application Intuis. L’application ne sait pas si une pièce est occupée. Gains estimés, environ ${Math.round(ADEME_PER_DEGREE * 100)} % de chauffage par degré sur ces heures, sans compter la remontée en température. Les chiffres font foi : l’IA choisit et explique.${unverified}</p>
    <p class="hint muted insight-usage">${esc(usageLine(doc.model, doc.usage))}</p>
    ${doc.facts && !grouped ? sentHtml(doc) : ''}
  </section>`;
}
