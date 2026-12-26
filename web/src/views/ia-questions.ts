// #727: « Vos questions sur le mois », the answers written by the AI, under the analysis (Outils → Analyse
// IA). Loaded on demand (lazyCard, views/analyse.ts), and questions-ia.enc.json only with the meta's flag
// `has_ia_questions`; a failed read says so (A2), the page stays. A touch on a question shows its answer.
import { datasetDoc, ds } from '../app';
import { type Dataset, loadIaQuestions } from '../data';
import { iaQuestionsHtml } from '../ia-questions';
import { html } from '../trusted';
import { esc } from '../ui';

const questionsDoc = datasetDoc((d: Dataset) => loadIaQuestions(d));
/** The question touched last (kept while the page is redrawn). */
let open: string | null = null;

export function mountIaQuestions(el: HTMLElement | null) {
  if (!el || !ds?.meta.has_ia_questions) return;
  const fill = (focus: string | null = null) => {
    if (!el.isConnected) return;
    const doc = questionsDoc.get(ds, () => fill());
    el.removeAttribute('aria-busy');
    if (questionsDoc.status(ds) === 'failed') {
      el.innerHTML = html(`<h2 id="ia-questions-title">Vos questions sur le mois</h2><p class="hint muted" id="ia-questions-failed">${esc(navigator.onLine ? 'Les réponses n’ont pas pu être lues.' : 'Disponible au prochain accès réseau.')}</p>`);
      return;
    }
    if (!doc) {
      // still loading; once read, an unreadable document shows nothing (the collector writes the flag
      // only with an answer)
      const loading = questionsDoc.status(ds) !== 'ready';
      el.innerHTML = html(loading ? '<h2 id="ia-questions-title">Vos questions sur le mois</h2>' : '');
      el.toggleAttribute('aria-busy', loading);
      el.hidden = !loading;
      return;
    }
    el.innerHTML = html(iaQuestionsHtml(doc, open));
    el.querySelectorAll<HTMLButtonElement>('[data-ia-question]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation(); // not a state change of the app
        open = b.dataset.iaQuestion ?? null;
        fill(open);
      }),
    );
    // #353: the control used keeps the focus after the redraw
    if (focus) el.querySelector<HTMLElement>(`[data-ia-question="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  };
  fill();
}
