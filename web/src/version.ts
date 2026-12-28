// The release number, written once in package.json (version.test.ts holds pyproject.toml, the
// lock file and the CHANGELOG to it), and what Paramètres → À propos says when it is opened.
import { version } from '../package.json';

export const APP_VERSION = version;

/** Three short points for the reader, rewritten at each release (from CHANGELOG.md). */
export const WHATS_NEW = [
  '« Le mot de la semaine » : trois lignes rédigées par l’IA dans « Cette semaine », avec ce qui lui a été envoyé.',
  '« Ma facture » compte juste avec 10 ou 11 mensualités : si vous aviez changé de montant, vérifiez « Déjà versé ».',
  'La démonstration ne montre et ne modifie plus votre mensualité, votre budget ni vos pièces arrêtées.',
];

/** Closed by default; the native summary opens it with a click, Enter or Space. */
export const versionCard = () => `<details class="card fold" id="app-version"><summary><h2>Version ${APP_VERSION}</h2> <span class="fold-sub">quoi de neuf</span></summary>
  <ul>${WHATS_NEW.map((point) => `<li>${point}</li>`).join('')}</ul></details>`;
