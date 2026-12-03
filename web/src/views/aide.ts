// #748: ⚙ « Aide et lexique », in the full view as in the simple one (two gestures from the
// Accueil: ⚙, then this line). Every term of the lexicon with its definition, and the installation
// guide of the repository. Loaded on demand (pages.ts, lazyCard): not in the first screen.
import { GLOSSARY, TERMS } from '../lexicon';
import { repoDoc } from '../source-repo';
import { html } from '../trusted';
import { escapeHtml as esc } from '../charts';

/** The installation guide (docs/INSTALLER.md of the repository this build comes from). */
export const INSTALL_GUIDE = repoDoc('docs/INSTALLER.md');

/** The terms in alphabetical order (« COP » among the c), as a lexicon is read. */
export const lexiconOrder = () => [...TERMS].sort((a, b) => GLOSSARY[a].label.localeCompare(GLOSSARY[b].label, 'fr', { sensitivity: 'base' }));

export function mountHelp(el: HTMLElement) {
  el.innerHTML = html`<section class="card" id="lexique"><div class="card-head"><h2>Les mots de l’appli</h2></div>
    <p class="hint muted">Dans les pages, un mot souligné en pointillés se touche : sa définition s’affiche à côté.</p>
    <dl class="lexicon">${lexiconOrder()
      .map((t) => `<div><dt><dfn data-term="${t}">${esc(GLOSSARY[t].label)}</dfn></dt><dd>${esc(GLOSSARY[t].def)}</dd></div>`)
      .join('')}</dl></section>
  <section class="card"><div class="card-head"><h2>Installer l’appli chez soi</h2></div>
    <p>Le guide pas à pas, du dépôt GitHub à la première collecte : <a class="link" href="${INSTALL_GUIDE}" target="_blank" rel="noopener">guide d’installation</a> (sur GitHub).</p></section>
  <section class="card"><div class="card-head"><h2>Revoir la présentation</h2></div>
    <p>Les quatre écrans du premier lancement, sans rien redemander : <a class="link" href="#bienvenue">revoir la présentation</a>.</p></section>`;
}
