// #727: the answers of the month to the fixed questions, read as the collector writes them
// (collector/questions.py), and their card: the questions listed, one answer shown once touched, in a
// bubble tagged « rédigée par l'IA » that says « Les chiffres font foi »; the text of the AI escaped.
import { describe, expect, it } from 'vitest';
import { iaQuestionsOf } from './data';
import { iaQuestionsHtml, questionsMonth } from './ia-questions';

// The shape of tests/test_questions_ia.py's home (made-up values).
const DOC = {
  period: '2025-11',
  generated: '2025-12-02T04:50:00+00:00',
  model: 'claude-opus-5-5',
  verified: true,
  answers: [
    { id: 'cout', question: 'Pourquoi ce mois coûte plus (ou moins) que l’an dernier ?', markdown: 'Environ **120 €** contre 110 € un an avant.' },
    { id: 'piece', question: 'Quelle pièce a le plus dérivé ?', markdown: 'Salon de Zoé : 360 kWh contre 300.' },
  ],
  facts: { mois: 'novembre 2025', questions: [{ id: 'cout', faits: { cout_energie_estime_eur: 120 } }] },
  pseudonyms: { 'Pièce A': 'Salon de Zoé', 'Capteur A': 'Entrée' },
  usage: { requests: 1, input_tokens: 1200, output_tokens: 400, cost_usd: 0.0128, cost_eur: 0.0111 },
};

describe('iaQuestionsOf : la forme écrite par le collecteur', () => {
  it('lit les réponses, dans leur ordre', () => {
    expect(iaQuestionsOf(DOC)?.answers.map((a) => a.id)).toEqual(['cout', 'piece']);
  });

  it('écarte une réponse sans question, sans texte, d’id inconnu ou redite, et rien sans réponse', () => {
    const answers = [
      { id: 'cout', question: 'Q ?', markdown: 'R.' },
      { id: 'cout', question: 'Redite ?', markdown: 'Autre.' },
      { id: 'piece', question: ' ', markdown: 'R.' },
      { id: 'froid', question: 'Q ?', markdown: '  ' },
      { id: '__proto__', question: 'Q ?', markdown: 'R.' },
      { id: 'x"><img', question: 'Q ?', markdown: 'R.' },
      null,
      'texte',
    ];
    expect(iaQuestionsOf({ ...DOC, answers })?.answers).toEqual([{ id: 'cout', question: 'Q ?', markdown: 'R.' }]);
    expect(iaQuestionsOf({ ...DOC, answers: [] })).toBeNull();
    expect(iaQuestionsOf({ ...DOC, answers: 'cout' })).toBeNull();
    expect(iaQuestionsOf({ ...DOC, period: undefined })).toBeNull();
    expect(iaQuestionsOf(null)).toBeNull();
    expect(iaQuestionsOf([DOC])).toBeNull();
  });
});

describe('iaQuestionsHtml : une liste de questions, une réponse en bulle', () => {
  const doc = iaQuestionsOf(DOC)!;

  it('liste les questions, sans réponse tant qu’aucune n’est touchée', () => {
    const out = iaQuestionsHtml(doc, null);
    expect(out).toContain('Vos questions sur novembre 2025');
    expect(out.match(/data-ia-question="/g)).toHaveLength(2);
    expect(out).not.toContain('aria-pressed="true"');
    expect(out).not.toContain('chat-answer');
    expect(out).not.toContain('120 €');
  });

  it('touchée, la question et sa réponse en deux bulles, étiquetée, « Les chiffres font foi »', () => {
    const out = iaQuestionsHtml(doc, 'piece');
    expect(out).toContain('data-ia-question="piece" aria-pressed="true"');
    expect(out).toContain('data-ia-question="cout" aria-pressed="false"');
    const answer = out.slice(out.indexOf('chat-answer'));
    expect(out.indexOf('chat-question')).toBeLessThan(out.indexOf('chat-answer'));
    expect(out).toMatch(/chat-question[^>]*>.*Quelle pièce a le plus dérivé \?/);
    expect(answer).toContain('<span class="tag">rédigée par l&#39;IA</span>');
    expect(answer).toContain('Salon de Zoé : 360 kWh contre 300.');
    expect(answer).toContain('Les chiffres font foi');
    expect(answer).not.toContain('Attention');
    expect(out).toContain('coût estimé');
  });

  it('dit les nombres non vérifiés, et une question inconnue n’ouvre rien', () => {
    expect(iaQuestionsHtml({ ...doc, verified: false }, 'cout')).toContain('certains nombres des réponses n’ont pas pu être vérifiés');
    expect(iaQuestionsHtml(doc, 'froid')).not.toContain('chat-answer');
  });

  it('échappe le texte de l’IA et la question', () => {
    const evil = iaQuestionsOf({ ...DOC, answers: [{ id: 'cout', question: '<b>Q</b> ?', markdown: '<img src=x onerror=alert(1)> **gras**' }] })!;
    const out = iaQuestionsHtml(evil, 'cout');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('<b>Q</b>');
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out).toContain('<strong>gras</strong>');
  });

  it('montre ce qui a été envoyé, et les pseudonymes des pièces seulement', () => {
    const out = iaQuestionsHtml(doc, null);
    expect(out).toContain('Voir exactement ce qui a été envoyé');
    // the facts carry « kWh » and « consigne » in a <pre>, where no term can be touched (#748): said in a sentence
    expect(out).toMatch(/<p[^>]*>[^<]*kWh[^<]*consigne[^<]*<\/p>\s*<pre/);
    expect(out).toContain('Pièce A = Salon de Zoé');
    expect(out).not.toContain('Capteur A');
  });

  it('le mois : celui des faits, sinon la période', () => {
    expect(questionsMonth(doc)).toBe('novembre 2025');
    expect(questionsMonth({ ...doc, facts: undefined })).toBe('2025-11');
  });
});
