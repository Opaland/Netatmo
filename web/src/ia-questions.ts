// #727: the answers of the month to fixed questions, written by the AI (collector/questions.py), shown
// under the analysis of the month (Outils → Analyse IA) as a conversation: the list of the questions the
// collector had facts for, and, once one is touched, the question and its answer in two bubbles. The
// answer's bubble is tagged « rédigée par l'IA » and says « Les chiffres font foi »; the cost of the month
// and what was sent are shown under it. No key in the page: the answers are written by the night's
// collection, only read here. The text of the AI goes through renderMarkdown (escaped first), every other
// string through esc. Pure, tested in ia-questions.test.ts; mounted on demand by views/ia-questions.ts.
import type { IaQuestions } from './data';
import { AI_TAG } from './daynote';
import { pseudonymLegend, usageLine } from './insight';
import { renderMarkdown } from './markdown';
import { escapeHtml as esc } from './charts';

/** « octobre 2026 »: the month the collector wrote in the facts, else the period itself. */
export function questionsMonth(doc: IaQuestions): string {
  const facts = doc.facts && typeof doc.facts === 'object' ? (doc.facts as Record<string, unknown>) : {};
  return typeof facts.mois === 'string' && facts.mois.trim() ? facts.mois : doc.period;
}

/** The card's content (a string: the sink wraps it with `html`). `open`: the id of the question touched. */
export function iaQuestionsHtml(doc: IaQuestions, open: string | null): string {
  const answer = doc.answers.find((a) => a.id === open) ?? null;
  const verified = doc.verified === false ? ' <strong>Attention : certains nombres des réponses n’ont pas pu être vérifiés.</strong>' : '';
  const legend = pseudonymLegend(doc.pseudonyms).filter(([a]) => a.startsWith('Pièce ') || a.startsWith('prise '));
  const chat = answer
    ? `<div class="chat-bubble chat-question" id="ia-chat-question"><span class="sr-only">Votre question : </span>${esc(answer.question)}</div>
      <div class="chat-bubble chat-answer" id="ia-chat-answer">
        <p class="chat-head"><span class="tag">${esc(AI_TAG)}</span></p>
        <div class="md">${renderMarkdown(answer.markdown, 3)}</div>
        <p class="hint muted chat-trust">Les chiffres font foi : l’IA ne fait que rédiger autour de ceux calculés par l’application.${verified}</p>
      </div>`
    : '<p class="hint muted">Touchez une question : sa réponse s’affiche ici.</p>';
  return `<div class="card-head"><h2 id="ia-questions-title">Vos questions sur ${esc(questionsMonth(doc))}</h2></div>
    <p class="hint muted">Des réponses toutes prêtes, rédigées une fois par mois par l’IA à partir des chiffres calculés par l’application. Aucune question libre : rien ne part d’ici.</p>
    <div class="question-list ia-question-list" role="group" aria-label="Choisir une question">${doc.answers
      .map((a) => `<button type="button" class="chip" data-ia-question="${esc(a.id)}" aria-pressed="${a.id === answer?.id}" aria-controls="ia-chat">${esc(a.question)}</button>`)
      .join(' ')}</div>
    <div class="ia-chat" id="ia-chat" aria-live="polite">${chat}</div>
    <p class="hint muted insight-usage">${esc(usageLine(doc.model, doc.usage))}</p>
    ${
      doc.facts
        ? `<details class="table-details"><summary>Voir exactement ce qui a été envoyé à l'IA</summary>
      <p class="hint muted">Les énergies y sont en kWh, les températures en °C (moyenne mesurée et consigne).</p>
      <pre class="facts-json">${esc(JSON.stringify(doc.facts, null, 2))}</pre>
      ${
        legend.length
          ? `<p class="hint muted">Les pièces et les prises sont envoyées sous un pseudonyme. Correspondance, gardée dans vos données chiffrées et jamais envoyée :</p>
      <ul class="facts">${legend.map(([a, n]) => `<li>${esc(a)} = ${esc(n)}</li>`).join('')}</ul>`
          : ''
      }</details>`
        : ''
    }`;
}
