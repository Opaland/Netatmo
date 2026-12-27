// "Analyse du mois" card (loaded on demand by the Analyse view): text written by the AI,
// what was sent (pseudonyms only, S-5.7), model / tokens / cost folded under « Détails » and a useful
// vote (S-5.8). #753: the rooms and schedules the text cites are links built by the app.
import { activeRooms, ds } from '../app';
import { type Vote, loadVotes, pseudonymLegend, saveVote, usageLine, sentFacts, votable } from '../insight';
import { insightTargets, linkSplitter } from '../insight-links';
import { type LinkSplit, renderMarkdown } from '../markdown';
import { esc, longDate } from '../ui';
import { localDateTime, monthLong } from '../glossary';
import { html } from '../trusted';
import { icon, type IconName } from '../icons';

/** Summary for Accueil (#308, #311): the first heading of the text and the first two sentences after it. */
export function summaryOf(md: string): string {
  const lines = md.split('\n').map((l) => l.trim()).filter(Boolean);
  const title = lines.find((l) => l.startsWith('#'))?.replace(/^#+\s*/, '');
  const text = lines.find((l) => !/^(#|[-*] |\d+\. |\|)/.test(l));
  const two = text?.split(/(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ«])/).slice(0, 2).join(' ');
  return [title ? `**${title}**` : '', two ?? ''].filter(Boolean).join('\n\n');
}

/** #1013: the month the text is about: « Analyse du mois : octobre 2026 » (the demo's example has none). */
const monthOf = (period: string) => (votable(period) ? `\u00a0: ${monthLong(period)}` : '');

/** #753: the words of the analysis to link: this home's rooms (as shown) and the pseudonyms sent. */
function linksOf(pseudonyms: Record<string, string> | undefined): LinkSplit {
  return linkSplitter(insightTargets(activeRooms(), pseudonyms));
}

export function mountInsight(el: HTMLElement | null, summary = false) {
  const ins = ds?.insights;
  if (!el || !ins) return;
  const links = linksOf(ins.pseudonyms);
  if (summary) {
    el.removeAttribute('aria-busy');
    el.innerHTML = html`<div class="card-head"><h2>Analyse du mois${monthOf(ins.period)}</h2><span class="tag">rédigée par l'IA</span></div>
    <div class="md">${renderMarkdown(summaryOf(ins.markdown), 3, links)}</div>
    <p class="card-foot"><a class="link" href="#outils-analyse">Lire l'analyse complète</a></p>`;
    return;
  }
  const vote = loadVotes()[ins.period];
  const legend = pseudonymLegend(ins.pseudonyms);
  const btn = (v: Vote, label: string, mark: IconName) =>
    `<button type="button" class="chip" data-insight-vote="${v}" aria-pressed="${vote === v}">${icon(mark, 'inline')}&nbsp;${label}</button>`;
  el.removeAttribute('aria-busy');
  el.innerHTML = html`<div class="card-head"><h2>Analyse du mois${monthOf(ins.period)} <small class="muted">rédigée par l'IA</small></h2></div>
    <div class="md">${renderMarkdown(ins.markdown, 3, links)}</div>
    <p class="hint muted">Générée le ${esc(ins.generated.length > 10 ? localDateTime(ins.generated) : longDate(ins.generated))} à partir des chiffres calculés par l'application${
      ins.verified === false ? ' — <strong>attention : certains nombres du texte n\'ont pas pu être vérifiés</strong>' : ''
    }. Les chiffres font foi : l'IA ne fait que les commenter.</p>
    <details class="table-details insight-details"><summary>Détails</summary>
      <p class="hint muted insight-usage">${esc(usageLine(ins.model, ins.usage))}</p>
    </details>
    ${votable(ins.period) ? `<div class="controls insight-vote" role="group" aria-label="Cette analyse vous a-t-elle été utile ?">
      <span class="muted">Cette analyse vous a-t-elle été utile ?</span>
      ${btn('up', 'Utile', 'thumb-up')} ${btn('down', 'Pas utile', 'thumb-down')}
    </div>` : ''}
    ${
      ins.facts
        ? `<details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      ${sentFacts(ins.facts)}
      ${
        legend.length
          ? `<p class="hint muted">Les pièces, capteurs et prises sont envoyés sous un pseudonyme. Correspondance, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, n]) => `<li>${esc(a)} = ${esc(n)}</li>`).join('')}</ul>`
          : ''
      }</details>`
        : ''
    }`;
  el.querySelectorAll<HTMLButtonElement>('[data-insight-vote]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.insightVote as Vote;
      saveVote(ins.period, vote === v ? null : v); // a second click withdraws the vote
      mountInsight(el, summary);
    }),
  );
}
